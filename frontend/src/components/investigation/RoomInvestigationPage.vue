<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { EvidenceView, InvestigationOption, SceneView } from '../../api/types'
import { hotspotFor, mapHotspot } from '../../assets/sceneHotspots'
import { backdropSpecFor } from '../../assets/stageManifest'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

const game = useGameStore()
const stage = useStageStore()
const el = ref<HTMLElement | null>(null)
const heroEl = ref<HTMLElement | null>(null)
let returnTo: HTMLElement | null = null

const scene = computed(
  () => game.view?.scenes.find((item) => item.scene_id === stage.roomSceneId) ?? null,
)
const caseId = computed(() => game.view?.session.case_id ?? null)
const progress = computed(() => {
  if (!scene.value) return { done: 0, total: 0 }
  return {
    done: scene.value.actions.filter((action) => action.completed).length,
    total: scene.value.actions.length,
  }
})
const art = computed(() =>
  scene.value ? backdropSpecFor(caseId.value, scene.value.scene_id).image : undefined,
)
const canInvestigate = computed(
  () => game.view?.session.available_actions.includes('INVESTIGATE') ?? false,
)

/** 第一个可查的未完成动作就是“建议下一步”；锁定的动作给出服务器给的原因。 */
const nextId = computed(
  () =>
    scene.value?.actions.find((action) => !action.completed && action.enabled)?.action_id ?? null,
)

type ActionState = 'done' | 'next' | 'wait' | 'lock'
function stateOf(action: InvestigationOption): ActionState {
  if (action.completed) return 'done'
  if (!action.enabled) return 'lock'
  return action.action_id === nextId.value ? 'next' : 'wait'
}

const STATE_LABELS: Record<ActionState, string> = {
  done: '已勘查',
  next: '建议下一步',
  wait: '待查',
  lock: '锁定',
}

function actionable(action: InvestigationOption): boolean {
  const state = stateOf(action)
  return (state === 'next' || state === 'wait') && canInvestigate.value && !game.busy
}

function canOpen(action: InvestigationOption): boolean {
  return stateOf(action) === 'done' || actionable(action)
}

/** One action, two presentations: the archive row and (when calibrated) the pin.
 *  Completed ones reopen the same inspection shell in read-only review. */
function openAction(action: InvestigationOption) {
  if (stateOf(action) === 'done') {
    stage.inspect = { actionId: action.action_id, review: true }
    return
  }
  if (!actionable(action)) return
  stage.inspect = { actionId: action.action_id, review: false }
}

/** 已勘查的动作优先显示它当场拿到的证据；没有逐动作记录时提示到卷宗复查。 */
function findings(action: InvestigationOption): EvidenceView[] {
  if (!action.completed) return []
  const ids = stage.actionEvidence[action.action_id]
  if (!ids?.length) return []
  return (game.view?.evidence ?? []).filter((item) => ids.includes(item.evidence_id))
}

const roomEvidence = computed(() =>
  (game.view?.evidence ?? []).filter(
    (item) => item.source.kind === 'SCENE' && item.source.id === scene.value?.scene_id,
  ),
)

const rooms = computed<SceneView[]>(() => game.view?.scenes ?? [])
const roomIndex = computed(() =>
  rooms.value.findIndex((item) => item.scene_id === scene.value?.scene_id),
)
const previous = computed(() => (roomIndex.value > 0 ? rooms.value[roomIndex.value - 1] : null))
const upcoming = computed(() =>
  roomIndex.value >= 0 && roomIndex.value < rooms.value.length - 1
    ? rooms.value[roomIndex.value + 1]
    : null,
)

const activeId = ref<string | null>(null)
const heroBox = ref({ width: 0, height: 0 })
const imageBox = ref({ width: 1600, height: 900 })
let observer: ResizeObserver | null = null

watch(heroEl, (node) => {
  observer?.disconnect()
  observer = null
  if (!node) return
  const measure = () => {
    heroBox.value = { width: node.clientWidth, height: node.clientHeight }
  }
  measure()
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(measure)
  observer.observe(node)
})
onBeforeUnmount(() => observer?.disconnect())

function onArtLoad(event: Event) {
  const img = event.target as HTMLImageElement
  if (img.naturalWidth && img.naturalHeight) {
    imageBox.value = { width: img.naturalWidth, height: img.naturalHeight }
  }
}

/** Pins exist only where the art was calibrated; no art or no entry means the
 *  archive rows are the whole interaction. */
const pins = computed(() => {
  const current = scene.value
  if (!current || !art.value) return []
  return current.actions.flatMap((action, index) => {
    const point = hotspotFor(caseId.value, current.scene_id, action.action_id)
    if (!point) return []
    const mapped = mapHotspot(point, imageBox.value, heroBox.value)
    return [
      {
        action,
        index,
        flip: mapped.x > 60,
        style: { left: `${mapped.x}%`, top: `${mapped.y}%` },
      },
    ]
  })
})

function selectRoom(target: SceneView | null) {
  if (target) stage.openRoom(target.scene_id)
}

function close() {
  stage.closeRoom()
}

watch(
  () => stage.roomSceneId,
  (now) => {
    if (now) {
      returnTo = document.activeElement as HTMLElement | null
      void nextTick(() => el.value?.focus())
    } else if (returnTo?.isConnected) {
      returnTo.focus()
      returnTo = null
    }
  },
)
</script>

<template>
  <section
    v-if="scene && !stage.world3d && stage.mode === 'scene'"
    ref="el"
    class="room-page"
    data-testid="room-backdrop"
    tabindex="-1"
    :aria-label="`${scene.name}勘查`"
    @keydown.esc.stop="close"
  >
    <header class="topbar">
      <button type="button" class="back" data-testid="close-room" @click="close">← 案情板</button>
      <h2 class="title" data-testid="room-page-title">{{ scene.name }}</h2>
      <span class="spacer"></span>
      <button
        type="button"
        class="room-switch"
        data-testid="prev-room"
        :disabled="!previous"
        @click="selectRoom(previous)"
      >
        ← {{ previous?.name ?? '上一间' }}
      </button>
      <button
        type="button"
        class="room-switch"
        data-testid="next-room"
        :disabled="!upcoming"
        @click="selectRoom(upcoming)"
      >
        {{ upcoming?.name ?? '下一间' }} →
      </button>
    </header>

    <div ref="heroEl" class="hero">
      <img
        v-if="art"
        class="room-photo"
        data-testid="room-art"
        :src="art"
        alt=""
        @load="onArtLoad"
      />
      <div class="scrim" aria-hidden="true"></div>
      <div
        v-for="entry in pins"
        :key="entry.action.action_id"
        class="pin"
        :class="[
          stateOf(entry.action),
          { flip: entry.flip, active: activeId === entry.action.action_id },
        ]"
        :style="entry.style"
        :data-testid="`room-pin-${entry.action.action_id}`"
        :data-state="stateOf(entry.action)"
        aria-hidden="true"
        @click="openAction(entry.action)"
      >
        <span class="num">{{ entry.index + 1 }}</span>
        <span class="lbl"
          >{{ entry.action.label }}{{ stateOf(entry.action) === 'done' ? ' ✓' : '' }}</span
        >
      </div>
    </div>

    <section class="sheet" :data-testid="`scene-${scene.scene_id}`" aria-label="勘查记录">
      <header class="sheet-head">
        <h3>勘查记录</h3>
        <span class="progress" data-testid="room-page-progress">
          {{ progress.done }} / {{ progress.total }}
        </span>
        <span class="note">{{ scene.description }}</span>
      </header>

      <div class="cards" data-testid="scene-list">
        <article
          v-for="(action, index) in scene.actions"
          :key="action.action_id"
          class="card"
          :class="[stateOf(action), { active: activeId === action.action_id }]"
          :data-testid="`room-card-${action.action_id}`"
          :data-state="stateOf(action)"
        >
          <button
            type="button"
            class="row"
            :data-testid="`action-${action.action_id}`"
            :disabled="!canOpen(action)"
            :aria-label="`${action.label}，${STATE_LABELS[stateOf(action)]}`"
            :aria-describedby="
              stateOf(action) === 'lock' ? `reason-${action.action_id}` : undefined
            "
            @click="openAction(action)"
            @mouseenter="activeId = action.action_id"
            @mouseleave="activeId = null"
            @focus="activeId = action.action_id"
            @blur="activeId = null"
          >
            <span class="no">{{ index + 1 }}</span>
            <span class="body">
              <span class="name">{{ action.label }}</span>
              <span v-if="findings(action).length" class="result">
                获得
                <b v-for="item in findings(action)" :key="item.evidence_id">
                  {{ item.evidence_id }} {{ item.name }}
                </b>
              </span>
              <span
                v-else-if="stateOf(action) === 'lock'"
                :id="`reason-${action.action_id}`"
                class="result"
              >
                {{ action.disabled_reason ?? '条件尚未满足' }}
              </span>
              <span v-else-if="stateOf(action) === 'done'" class="result">
                结果已入卷 · 点击复查
              </span>
              <span v-else-if="stateOf(action) === 'wait'" class="result">可按顺序勘查</span>
            </span>
            <span class="chip" :class="stateOf(action)">{{ STATE_LABELS[stateOf(action)] }}</span>
          </button>
        </article>
      </div>

      <footer class="sheet-foot">
        <span class="out">
          <template v-if="roomEvidence.length">
            本室产出：
            <b v-for="item in roomEvidence" :key="item.evidence_id">
              {{ item.evidence_id }} {{ item.name }}
            </b>
          </template>
          <template v-else>本室还没有产出证据。</template>
        </span>
      </footer>
    </section>
  </section>
</template>

<style scoped>
.room-page {
  position: fixed;
  inset: 0;
  z-index: 1500;
  overflow: hidden;
  background: var(--tm-ink);
  outline: none;
}
.topbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 20;
  height: 76px;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 28px;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--tm-ink) 94%, transparent),
    transparent
  );
}
.back,
.room-switch {
  height: 38px;
  padding: 0 14px;
  border: 1px solid var(--tm-border);
  border-radius: 6px;
  background: color-mix(in srgb, var(--tm-cork) 80%, transparent);
  color: var(--tm-paper);
  font: inherit;
  font-size: 13.5px;
}
.back:hover,
.room-switch:hover:not(:disabled) {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
}
.room-switch:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.title {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 22px;
  letter-spacing: 0.04em;
}
.spacer {
  flex: 1;
}

.hero {
  position: absolute;
  left: 0;
  right: 0;
  top: 76px;
  bottom: 300px;
  overflow: hidden;
}
.room-photo {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: brightness(0.92);
}
.scrim {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    linear-gradient(
      180deg,
      color-mix(in srgb, var(--tm-ink) 55%, transparent),
      color-mix(in srgb, var(--tm-ink) 6%, transparent) 40%,
      color-mix(in srgb, var(--tm-ink) 55%, transparent)
    ),
    radial-gradient(
      120% 90% at 50% 40%,
      transparent 45%,
      color-mix(in srgb, var(--tm-ink) 45%, transparent)
    );
}

.pin {
  position: absolute;
  width: 34px;
  height: 34px;
  transform: translate(-50%, -50%);
  z-index: 5;
}
.pin.next,
.pin.wait,
.pin.done {
  cursor: pointer;
}
.pin.lock {
  cursor: default;
}
.pin .num {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 14px;
  font-weight: 700;
  color: var(--tm-amber);
  background: color-mix(in srgb, var(--tm-ink) 88%, transparent);
  border: 1px solid var(--tm-amber);
  box-shadow:
    0 0 0 5px color-mix(in srgb, var(--tm-amber) 16%, transparent),
    0 8px 18px rgba(0, 0, 0, 0.5);
}
.pin .lbl {
  position: absolute;
  left: 44px;
  top: 50%;
  transform: translateY(-50%);
  padding: 5px 10px;
  border-radius: 4px;
  border: 1px solid var(--tm-border);
  background: color-mix(in srgb, var(--tm-ink) 88%, transparent);
  color: var(--tm-paper);
  font-size: 12.5px;
  white-space: nowrap;
}
.pin.flip .lbl {
  left: auto;
  right: 44px;
}
.pin.next .num {
  animation: breathe 1.6s ease-in-out infinite;
}
.pin.done .num {
  opacity: 0.78;
}
.pin.active .num {
  box-shadow:
    0 0 0 8px color-mix(in srgb, var(--tm-amber) 22%, transparent),
    0 8px 18px rgba(0, 0, 0, 0.5);
}
.pin.lock .num {
  border-color: var(--tm-border);
  color: var(--tm-text-muted);
  box-shadow: none;
}
.pin.lock .lbl {
  color: var(--tm-text-muted);
}
@keyframes breathe {
  0%,
  100% {
    box-shadow:
      0 0 0 5px color-mix(in srgb, var(--tm-amber) 15%, transparent),
      0 8px 18px rgba(0, 0, 0, 0.5);
  }
  50% {
    box-shadow:
      0 0 0 12px color-mix(in srgb, var(--tm-amber) 6%, transparent),
      0 8px 18px rgba(0, 0, 0, 0.5);
  }
}

.sheet {
  position: absolute;
  left: 28px;
  right: 28px;
  bottom: 24px;
  height: 264px;
  z-index: 20;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 12px;
  padding: 14px 18px 16px;
  border: 1px solid var(--tm-border);
  border-radius: 12px;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--tm-ink) 90%, transparent),
    color-mix(in srgb, var(--tm-ink) 97%, transparent)
  );
  box-shadow: 0 -18px 50px rgba(0, 0, 0, 0.45);
}
.sheet-head {
  display: flex;
  align-items: baseline;
  gap: 12px;
  min-width: 0;
}
.sheet-head h3 {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 17px;
  font-weight: 600;
}
.progress {
  color: var(--tm-amber);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.note {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--tm-text-muted);
}
.cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
  align-content: start;
  overflow-y: auto;
  padding-right: 4px;
  scrollbar-width: thin;
}
.card {
  border: 1px solid var(--tm-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--tm-cork) 80%, transparent);
  overflow: hidden;
}
.card.next {
  border-color: color-mix(in srgb, var(--tm-amber) 55%, transparent);
  background: color-mix(in srgb, var(--tm-amber) 10%, transparent);
}
.card.active {
  border-color: color-mix(in srgb, var(--tm-amber) 45%, transparent);
}
.card.lock {
  opacity: 0.8;
}
.row {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto;
  gap: 10px;
  align-items: center;
  width: 100%;
  padding: 10px 12px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.row:disabled {
  cursor: default;
}
.row:focus-visible {
  outline: 2px solid var(--tm-amber);
  outline-offset: -2px;
}
.card .no {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 15px;
  color: var(--tm-amber);
}
.body {
  display: block;
  min-width: 0;
}
.name {
  display: block;
  font-size: 14px;
}
.result {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: var(--tm-text-muted);
}
.result b {
  color: var(--tm-amber);
  font-weight: 600;
  margin-right: 8px;
}
.chip {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--tm-border);
  color: var(--tm-text-muted);
  font-size: 11.5px;
  white-space: nowrap;
}
.chip.done {
  color: var(--tm-amber);
  border-color: color-mix(in srgb, var(--tm-amber) 55%, transparent);
}
.chip.next {
  color: var(--tm-ink);
  border-color: var(--tm-amber);
  background: var(--tm-amber);
  font-weight: 700;
}
.chip.lock {
  border-style: dashed;
}
.sheet-foot {
  display: flex;
  align-items: center;
  gap: 12px;
  border-top: 1px solid var(--tm-border);
  padding-top: 10px;
}
.out {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: var(--tm-text-muted);
}
.out b {
  color: var(--tm-amber);
  font-weight: 600;
}

@media (max-width: 1099px) {
  .hero {
    bottom: 340px;
  }
  .sheet {
    height: 304px;
    left: 16px;
    right: 16px;
    bottom: 16px;
  }
}
@media (max-width: 767px) {
  .topbar {
    height: 64px;
    gap: 8px;
    padding: 0 14px;
  }
  .title {
    font-size: 18px;
  }
  .room-switch {
    padding: 0 8px;
    font-size: 12.5px;
  }
  .hero {
    top: 64px;
    bottom: 46vh;
  }
  .sheet {
    height: 44vh;
  }
  .cards {
    grid-template-columns: minmax(0, 1fr);
  }
  .note {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .pin.next .num {
    animation: none;
  }
}
</style>
