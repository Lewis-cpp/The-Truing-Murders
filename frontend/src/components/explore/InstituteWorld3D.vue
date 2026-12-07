<script setup lang="ts">
// Hosts the full-screen 3D floor and bridges it to the stores. Without WebGL (jsdom, old
// GPUs, a failed context) nothing renders here and the floorplan survey list takes over.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'
import { REGION_LABELS } from '../../world3d/floorplan'
import { isTypingTarget } from '../../world3d/controller'
import { createPointerCapture } from '../../world3d/pointerCapture'
import { playCue } from '../../world3d/spatialAudio'
import type { InstituteEngine } from '../../world3d/InstituteEngine'

const game = useGameStore()
const stage = useStageStore()
const canvas = ref<HTMLCanvasElement | null>(null)
const capture = createPointerCapture()
const supported = ref(webglProbe())
let engine: InstituteEngine | null = null
const tokens = new Map<string, number>()

function webglProbe(): boolean {
  if (typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)) return false
  try {
    const probe = document.createElement('canvas')
    return Boolean(probe.getContext('webgl2') ?? probe.getContext('webgl'))
  } catch {
    return false
  }
}

const sceneName = (id: string) =>
  game.view?.scenes.find((s) => s.scene_id === id)?.name ?? REGION_LABELS[id as 'S01'] ?? id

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

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  if (!supported.value || !canvas.value) return
  try {
    const { InstituteEngine } = await import('../../world3d/InstituteEngine')
    if (!canvas.value) return
    const labels = Object.fromEntries(
      (['S01', 'S02', 'S03', 'S04'] as const).map((id) => [id, REGION_LABELS[id]]),
    )
    engine = new InstituteEngine(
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
      },
      {
        ...stage.explore,
        reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
        capture,
        roomLabels: labels,
      },
    )
    stage.world3d = true
    // Opt-in hooks for the real-browser acceptance walk; nothing in the game uses them.
    if (new URLSearchParams(location.search).has('debug3d'))
      (window as unknown as { __tm3d: unknown }).__tm3d = engine.debug()
    engine.setMode(stage.mode === 'lobby' ? 'orbit' : 'explore')
    syncWorld()
    applyOverlays()
  } catch {
    // A refused or lost context: stay on the 2D floorplan.
    engine?.dispose()
    engine = null
    stage.world3d = false
    supported.value = false
  }
})

function applyOverlays() {
  for (const [reason, open] of Object.entries(stage.overlays)) {
    const keyboardOverlay =
      stage.pointerLocked &&
      ((reason === 'inspect' && stage.inspect?.fromWorld) ||
        (reason === 'stage' && stage.mode === 'interrogation'))
    const needsCursor = open && !keyboardOverlay
    const held = tokens.get(reason)
    if (needsCursor && held === undefined) tokens.set(reason, capture.acquire(reason))
    else if (!needsCursor && held !== undefined) {
      capture.release(held)
      tokens.delete(reason)
    }
  }
  // Keyboard-operated overlays pause walking without giving up the browser's lock.
  // Re-requesting it after an async save is blocked by browsers without a new gesture.
  engine?.setInputEnabled(!Object.values(stage.overlays).some(Boolean))
}

watch([() => stage.overlays, () => stage.pointerLocked, () => stage.mode], applyOverlays)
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
  window.removeEventListener('keydown', onKeydown)
  engine?.dispose()
  engine = null
  stage.world3d = false
})
</script>

<template>
  <!-- Decoration for assistive tech: the floorplan's survey list is the accessible path. -->
  <canvas
    v-if="supported"
    ref="canvas"
    class="world3d"
    :class="{ 'world3d-hidden': stage.mode === 'lobby' }"
    aria-hidden="true"
  />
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
}
.world3d-hidden {
  visibility: hidden;
}
</style>
