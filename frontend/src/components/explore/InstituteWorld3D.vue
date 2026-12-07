<script setup lang="ts">
// Hosts the full-screen 3D floor and bridges it to the stores. Without WebGL (jsdom, old
// GPUs, a failed or lost context) the painted backdrop and 2D floorplan survey take over,
// accompanied by a calm 2D degradation prompt until WebGL is restored or re-initialized.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElButton } from 'element-plus'
import { useGameStore } from '../../stores/game'
import { useStageStore, type DossierTab } from '../../stores/stage'
import { REGION_LABELS } from '../../world3d/floorplan'
import { isTypingTarget } from '../../world3d/controller'
import { createPointerCapture } from '../../world3d/pointerCapture'
import { playCue } from '../../world3d/spatialAudio'
import type { InstituteEngine } from '../../world3d/InstituteEngine'

const game = useGameStore()
const stage = useStageStore()
const canvas = ref<HTMLCanvasElement | null>(null)
const fallbackCard = ref<HTMLElement | null>(null)
const capture = createPointerCapture()
const canvasKey = ref(0)
const supported = ref(false)
const contextLost = ref(false)
const fallbackExpanded = ref(false)
const retrying = ref(false)
const retryMessage = ref<string | null>(null)
let engine: InstituteEngine | null = null
let unmounted = false
const tokens = new Map<string, number>()
let resumePointerLock = false

function isJsdom(): boolean {
  return typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)
}

function webglProbe(): boolean {
  if (isJsdom()) return false
  try {
    const probe = document.createElement('canvas')
    const gl = probe.getContext('webgl2') ?? probe.getContext('webgl')
    if (!gl) return false
    ;(gl as WebGLRenderingContext).getExtension?.('WEBGL_lose_context')?.loseContext?.()
    return true
  } catch {
    return false
  }
}

const sceneName = (id: string) =>
  game.view?.scenes.find((s) => s.scene_id === id)?.name ?? REGION_LABELS[id as 'S01'] ?? id

const openRooms = computed(() => game.view?.scenes ?? [])
const hasSuspects = computed(() => (game.view?.npcs.length ?? 0) > 0)

const showFallbackOverlay = computed(
  () =>
    stage.webglFallback !== null &&
    fallbackExpanded.value &&
    stage.mode === 'scene' &&
    !stage.inspect &&
    !stage.prologueOpen &&
    !stage.settingsOpen,
)

const showFallbackBar = computed(() => stage.webglFallback !== null && !showFallbackOverlay.value)

const fallbackEyebrow = computed(() =>
  stage.webglFallback === 'lost' ? '图形上下文暂离 · 2D 应急视图' : '3D 渲染不可用 · 2D 案件视图',
)

const fallbackTitle = computed(() =>
  stage.webglFallback === 'lost'
    ? '3D 画面暂时中断，案件进度已保留'
    : '已自动切换至 2D 平面勘查视图',
)

const fallbackDescription = computed(() =>
  stage.webglFallback === 'lost'
    ? '浏览器 WebGL 图形上下文已丢失，3D 渲染已安全暂停并释放鼠标锁定。您可以立即使用 2D 平面勘查、卷宗与审讯继续推理；图形上下文恢复后将自动切回 3D 场景。'
    : '当前浏览器未能初始化 3D WebGL 渲染环境，已为您平稳降级至 2D 平面勘查模式。切换房间、现场调查、卷宗比对与审讯指控均可正常进行。',
)

const compactLabel = computed(() =>
  stage.webglFallback === 'lost'
    ? '2D 降级模式 · 等待 3D 自动恢复'
    : '2D 平面模式 · 3D 渲染暂不可用',
)

function interact(id: string) {
  const view = game.view
  if (!view || stage.mode !== 'scene' || game.busy || stage.inspect) return
  const [kind, key] = id.split(':')
  if (kind === 'npc') {
    const npc = view.npcs.find((n) => n.npc_id === key)
    if (npc?.is_contactable && view.session.available_actions.includes('SET_INTERROGATION'))
      void game.talk(npc.npc_id)
    else stage.say(`${npc?.name ?? '对方'}现在不方便交谈。`)
    return
  }
  if (kind === 'door') {
    if (!engine?.toggleDoor(key)) stage.say(`🔒 ${sceneName(key)}门禁已锁 · 需在现场获取前置线索`)
    syncDoors()
    return
  }
  const scene = view.scenes.find((s) => s.actions.some((a) => a.action_id === key))
  const action = scene?.actions.find((a) => a.action_id === key)
  if (!action) return
  if (action.completed) {
    stage.inspect = { actionId: key, review: true, fromWorld: true }
  } else if (!action.enabled || !view.session.available_actions.includes('INVESTIGATE')) {
    playCue('locked')
    stage.say(action.disabled_reason ?? '现在还不能调查这里。')
  } else {
    stage.inspect = { actionId: key, review: false, fromWorld: true }
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.defaultPrevented) return
  if (!stage.world3d || stage.mode !== 'scene' || e.repeat || isTypingTarget(e.target)) return
  if (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    stage.inspect ||
    stage.settingsOpen ||
    stage.prologueOpen
  )
    return
  const view = game.view
  if (e.code === 'KeyM') {
    stage.floorplanOpen = !stage.floorplanOpen
  } else if (
    e.code === 'Tab' &&
    (stage.pointerLocked || !document.activeElement || document.activeElement === document.body)
  ) {
    // From the 3D view (looking around, or nothing focused) Tab opens or closes the dossier;
    // once a control has focus, Tab moves focus as usual so the page stays keyboard-usable.
    e.preventDefault()
    stage.toggleDossier('evidence')
  } else if (e.code === 'KeyT') {
    stage.explore.flashlight = !stage.explore.flashlight
  } else if (e.code === 'KeyF' && view?.session.available_actions.includes('OPEN_ACCUSATION')) {
    void game.openAccusation()
  } else if (/^Digit[1-9]$/.test(e.code) && !stage.floorplanOpen && !stage.dossier) {
    const item = view?.evidence[Number(e.code.slice(5)) - 1]
    if (item) stage.peekEvidenceId = item.evidence_id
  } else if (e.code === 'Escape') {
    if (stage.peekEvidenceId) stage.peekEvidenceId = null
    else if (stage.floorplanOpen) stage.floorplanOpen = false
  }
}

const openScenes = computed(() => (game.view?.scenes ?? []).map((s) => s.scene_id).join(','))
const npcStatesKey = computed(() =>
  (game.view?.npcs ?? []).map((n) => `${n.npc_id}:${n.display_state}`).join(','),
)
const actionStatesKey = computed(() =>
  (game.view?.scenes ?? [])
    .flatMap((s) =>
      s.actions.map((a) => `${a.action_id}:${Number(a.enabled)}:${Number(a.completed)}`),
    )
    .join(','),
)

function syncDoors() {
  stage.openDoors = engine
    ? (['S01', 'S02', 'S03', 'S04'] as const).filter((id) => engine!.isDoorOpen(id))
    : []
}

function syncWorld() {
  if (!engine) return
  const fresh = engine.sync(
    openScenes.value.split(',').filter(Boolean),
    (game.view?.npcs ?? []).map((n) => ({ npcId: n.npc_id, displayState: n.display_state })),
    (game.view?.scenes ?? []).flatMap((s) =>
      s.actions.map((a) => ({ actionId: a.action_id, enabled: a.enabled, completed: a.completed })),
    ),
  )
  for (const id of fresh) stage.say(`${sceneName(id)}门禁已解锁`)
  syncDoors()
}

function handleContextLost(expand = true) {
  if (unmounted) return
  contextLost.value = true
  stage.world3d = false
  stage.target = null
  stage.pointerLocked = false
  stage.webglFallback = 'lost'
  if (expand) fallbackExpanded.value = true
  retryMessage.value = null
}

function handleContextRestored() {
  if (unmounted) return
  contextLost.value = false
  stage.webglFallback = null
  fallbackExpanded.value = false
  retryMessage.value = null
  stage.world3d = true
  engine?.setMode(stage.mode === 'lobby' ? 'orbit' : 'explore')
  syncWorld()
  applyOverlays()
  stage.say('3D 画面已自动恢复')
}

function enter2dView() {
  fallbackExpanded.value = false
  stage.dossier = null
  void nextTick(() => {
    document.getElementById('floorplan')?.focus()
  })
}

function enter2dScene(sceneId: string) {
  stage.showScene(sceneId)
  enter2dView()
}

function open2dDossier(tab: DossierTab) {
  fallbackExpanded.value = false
  stage.dossier = tab
}

async function initEngine(isRetry = false): Promise<boolean> {
  if (unmounted) return false
  retryMessage.value = null

  if (!webglProbe()) {
    engine?.dispose()
    engine = null
    contextLost.value = false
    stage.world3d = false
    supported.value = false
    if (!isJsdom()) {
      stage.webglFallback = 'failed'
      if (!isRetry) fallbackExpanded.value = true
      else retryMessage.value = '当前浏览器仍无法创建 WebGL 上下文，请继续使用 2D 勘查视图。'
    }
    return false
  }

  supported.value = true
  await nextTick()
  if (unmounted || !canvas.value) return false

  try {
    const { InstituteEngine } = await import('../../world3d/InstituteEngine')
    if (unmounted || !canvas.value) return false
    const labels = Object.fromEntries(
      (['S01', 'S02', 'S03', 'S04'] as const).map((id) => [id, REGION_LABELS[id]]),
    )
    const nextEngine = new InstituteEngine(
      canvas.value,
      {
        onTarget: (id) => (stage.target = id),
        onRegion: (region) => stage.enterRegion(region),
        onInteract: interact,
        onPose: (x, z, yaw) => (stage.player = { x, z, yaw }),
        onLockChange: (locked) => (stage.pointerLocked = locked),
        onLowFps: (silent) => {
          stage.explore.quality = 'performance'
          if (!silent) stage.say('画面较卡，已自动切换到性能流畅档（可在设置中改回）')
        },
        onLockedDoor: (id) => stage.say(`🔒 ${sceneName(id)}门禁已锁 · 需在现场获取前置线索`),
        onContextLost: handleContextLost,
        onContextRestored: handleContextRestored,
      },
      {
        ...stage.explore,
        reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
        capture,
        roomLabels: labels,
      },
    )
    engine = nextEngine
    // Opt-in hooks for the real-browser acceptance walk; nothing in the game uses them.
    if (new URLSearchParams(location.search).has('debug3d'))
      (window as unknown as { __tm3d: unknown }).__tm3d = engine.debug()

    if (engine.isContextLost) {
      handleContextLost(!isRetry)
      if (isRetry)
        retryMessage.value = 'WebGL 图形上下文仍处于丢失状态，请继续使用 2D 视图或稍后重试。'
      return false
    }

    contextLost.value = false
    stage.webglFallback = null
    fallbackExpanded.value = false
    retryMessage.value = null
    stage.world3d = true
    engine.setMode(stage.mode === 'lobby' ? 'orbit' : 'explore')
    syncWorld()
    applyOverlays()
    if (isRetry) stage.say('3D 画面已重新加载')
    return true
  } catch {
    // A refused or failed WebGL context: degrade cleanly to the 2D floorplan with prompt.
    engine?.dispose()
    engine = null
    contextLost.value = false
    stage.world3d = false
    supported.value = false
    stage.webglFallback = 'failed'
    if (!isRetry) fallbackExpanded.value = true
    else retryMessage.value = '3D 渲染重新初始化失败，已保持在 2D 勘查模式。'
    return false
  }
}

async function retry3d() {
  if (retrying.value || unmounted) return
  retrying.value = true
  try {
    engine?.dispose()
    engine = null
    contextLost.value = false
    canvasKey.value += 1
    await initEngine(true)
  } finally {
    retrying.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  // The prologue covers the world. Leave WebGL startup until the player dismisses it.
  if (stage.prologueOpen) {
    watch(
      () => stage.prologueOpen,
      () => {
        // Give the browser a frame to remove the overlay before compiling the first 3D frame.
        requestAnimationFrame(() => requestAnimationFrame(() => void initEngine()))
      },
      { once: true, flush: 'post' },
    )
  } else {
    void initEngine()
  }
})

function applyOverlays() {
  const overlays = Object.entries(stage.overlays)
  const overlayOpen = overlays.some(([, open]) => open)
  if (stage.mode === 'lobby' || contextLost.value) resumePointerLock = false
  else if (overlayOpen && capture.free && stage.pointerLocked) resumePointerLock = true

  for (const [reason, open] of overlays) {
    if (open && !tokens.has(reason)) tokens.set(reason, capture.acquire(reason))
  }
  for (const [reason, open] of overlays) {
    const token = tokens.get(reason)
    if (open || token === undefined) continue
    capture.release(token)
    tokens.delete(reason)
  }
  engine?.setInputEnabled(!overlayOpen)
  if (!overlayOpen && resumePointerLock) {
    resumePointerLock = false
    engine?.requestLock()
  }
}

watch(showFallbackOverlay, (open) => {
  if (open) void nextTick(() => fallbackCard.value?.focus())
})
watch(() => stage.overlays, applyOverlays, { deep: true })
watch([openScenes, npcStatesKey, actionStatesKey], syncWorld)
watch(
  () => game.view?.session.session_id,
  (next, prev) => {
    if (next && prev && next !== prev) {
      engine?.reset()
      syncWorld()
      syncDoors()
    }
  },
)
watch(
  () => stage.mode,
  (mode) => engine?.setMode(mode === 'lobby' ? 'orbit' : 'explore'),
)
watch(
  () => stage.explore,
  (value) => {
    engine?.setFlashlight(value.flashlight)
    engine?.setQuality(value.quality)
    engine?.setSensitivity(value.sensitivity)
  },
  { deep: true },
)
watch(
  () => stage.teleportTo,
  (req) => {
    if (req) engine?.teleport(req.sceneId)
    syncDoors()
  },
)
// Questioning someone pushes the camera in on them; leaving hands the view back.
watch(
  () => game.view?.session.active_npc_id,
  (npcId) => (npcId ? engine?.focus(`npc:${npcId}`) : engine?.unfocus()),
)
watch(
  () => stage.inspect,
  (now) => {
    if (now?.fromWorld && !now.review) engine?.focus(`prop:${now.actionId}`)
    else engine?.unfocus()
  },
)

onBeforeUnmount(() => {
  unmounted = true
  window.removeEventListener('keydown', onKeydown)
  engine?.dispose()
  engine = null
  stage.world3d = false
  stage.webglFallback = null
  stage.pointerLocked = false
  stage.target = null
  stage.openDoors = []
})
</script>

<template>
  <!-- Decoration for assistive tech: the floorplan's survey list is the accessible path. -->
  <canvas
    v-if="supported"
    :key="canvasKey"
    ref="canvas"
    class="world3d"
    :class="{ 'is-lost': contextLost }"
    aria-hidden="true"
  />

  <div
    v-if="showFallbackOverlay"
    class="fallback-backdrop"
    data-testid="webgl-fallback"
    @click.self="enter2dView"
  >
    <section
      ref="fallbackCard"
      class="fallback-card tm-panel"
      data-testid="webgl-fallback-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="webgl-fallback-title"
      tabindex="-1"
      @keydown.esc="enter2dView"
    >
      <p class="eyebrow">{{ fallbackEyebrow }}</p>
      <h2 id="webgl-fallback-title" class="fallback-title">{{ fallbackTitle }}</h2>
      <p class="fallback-desc">{{ fallbackDescription }}</p>

      <div v-if="openRooms.length" class="fallback-rooms">
        <p class="rooms-label">快速切换至 2D 房间勘查</p>
        <div class="room-pills">
          <button
            v-for="room in openRooms"
            :key="room.scene_id"
            type="button"
            class="scene-tab"
            :data-testid="`webgl-room-${room.scene_id}`"
            :aria-pressed="stage.sceneId === room.scene_id"
            @click="enter2dScene(room.scene_id)"
          >
            {{ room.name }}
          </button>
        </div>
      </div>

      <div class="fallback-actions">
        <ElButton type="primary" data-testid="webgl-use-2d" @click="enter2dView">
          继续 2D 平面勘查
        </ElButton>
        <ElButton data-testid="webgl-open-dossier" @click="open2dDossier('evidence')">
          打开侦探卷宗
        </ElButton>
        <ElButton
          v-if="hasSuspects"
          data-testid="webgl-open-suspects"
          @click="open2dDossier('suspects')"
        >
          查看嫌疑人
        </ElButton>
        <ElButton data-testid="webgl-retry-3d" :loading="retrying" @click="retry3d">
          尝试重新加载 3D
        </ElButton>
      </div>

      <p v-if="retryMessage" class="retry-note" data-testid="webgl-retry-note" aria-live="polite">
        {{ retryMessage }}
      </p>
    </section>
  </div>

  <aside
    v-else-if="showFallbackBar"
    class="fallback-bar tm-panel"
    data-testid="webgl-fallback-bar"
    role="region"
    aria-label="2D 降级运行提示"
  >
    <span class="status-dot" aria-hidden="true" />
    <span class="bar-text">{{ retryMessage ?? compactLabel }}</span>
    <div class="bar-actions">
      <ElButton size="small" data-testid="webgl-retry-3d" :loading="retrying" @click="retry3d">
        重新加载 3D
      </ElButton>
      <ElButton
        v-if="stage.mode === 'scene'"
        size="small"
        text
        data-testid="webgl-expand-fallback"
        @click="fallbackExpanded = true"
      >
        详情
      </ElButton>
    </div>
  </aside>
</template>

<style scoped>
.world3d {
  position: fixed;
  inset: 0;
  z-index: 0;
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  transition: opacity var(--tm-motion-duration);
}
.world3d.is-lost {
  opacity: 0;
  pointer-events: none;
}
.fallback-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1600;
  display: grid;
  place-items: center;
  padding: 16px;
  background: color-mix(in srgb, var(--tm-ink) 74%, transparent);
  backdrop-filter: blur(4px);
}
.fallback-card {
  box-sizing: border-box;
  width: min(540px, 100%);
  padding: 22px 24px;
  border-top: 2px solid var(--tm-amber);
  box-shadow: 0 22px 56px rgb(0 0 0 / 65%);
  display: grid;
  gap: 14px;
}
.fallback-title {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.3rem;
  color: var(--tm-paper);
}
.fallback-desc {
  margin: 0;
  color: var(--tm-text-muted);
  font-size: 0.92rem;
  line-height: 1.65;
}
.fallback-rooms {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  background: color-mix(in srgb, var(--tm-ink) 65%, transparent);
  border: 1px solid var(--tm-border);
  border-radius: 5px;
}
.rooms-label {
  margin: 0;
  font-size: 0.8rem;
  color: var(--tm-text-muted);
}
.room-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.fallback-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.fallback-actions .el-button + .el-button {
  margin-left: 0;
}
.retry-note {
  margin: 0;
  font-size: 0.84rem;
  color: var(--tm-amber);
}
.fallback-bar {
  position: fixed;
  top: 14px;
  left: 50%;
  z-index: 1420;
  transform: translateX(-50%);
  max-width: min(560px, calc(100vw - 240px));
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  padding: 8px 12px;
  background: color-mix(in srgb, var(--tm-surface) 95%, transparent);
  border-color: color-mix(in srgb, var(--tm-amber) 45%, var(--tm-border));
  box-shadow: 0 10px 28px rgb(0 0 0 / 45%);
}
.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--tm-amber);
  flex-shrink: 0;
}
.bar-text {
  font-size: 0.84rem;
  color: var(--tm-paper);
}
.bar-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.bar-actions .el-button + .el-button {
  margin-left: 0;
}
@media (max-width: 960px) {
  .fallback-bar {
    top: 66px;
    left: 14px;
    transform: none;
    max-width: calc(100vw - 28px);
  }
}
</style>
