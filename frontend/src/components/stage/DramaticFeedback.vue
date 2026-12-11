<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { ElAlert } from 'element-plus'
import { useAudio } from '../../composables/useAudio'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

interface Callout {
  id: number
  kind: 'evidence' | 'scene' | 'phase' | 'impact'
  eyebrow: string
  title: string
  detail: string
}

const EVIDENCE_KINDS: Record<string, string> = {
  DIGITAL: '电子记录',
  PHYSICAL: '物证勘验',
  DOCUMENT: '书面卷宗',
}

const game = useGameStore()
const stage = useStageStore()
const audio = useAudio()
const callouts = ref<Callout[]>([])

let nextId = 1
let trackedSessionId: string | null = null
let seenEvidenceIds = new Set<string>()
let seenSceneIds = new Set<string>()
let lastPhase: string | null = null
const timers = new Map<number, ReturnType<typeof setTimeout>>()

function pushCallout(item: Omit<Callout, 'id'>) {
  const id = nextId++
  callouts.value.push({ id, ...item })
  if (callouts.value.length > 3) {
    const dropped = callouts.value.shift()
    if (dropped) {
      const existing = timers.get(dropped.id)
      if (existing) clearTimeout(existing)
      timers.delete(dropped.id)
    }
  }
  const timer = setTimeout(() => {
    callouts.value = callouts.value.filter((entry) => entry.id !== id)
    timers.delete(id)
  }, 4200)
  timers.set(id, timer)
}

watch(
  () => game.view,
  (view) => {
    if (!view) {
      trackedSessionId = null
      seenEvidenceIds = new Set()
      seenSceneIds = new Set()
      lastPhase = null
      return
    }
    const sid = view.session.session_id
    if (sid !== trackedSessionId) {
      trackedSessionId = sid
      seenEvidenceIds = new Set(view.evidence.map((item) => item.evidence_id))
      seenSceneIds = new Set(view.scenes.map((scene) => scene.scene_id))
      lastPhase = view.session.phase
      return
    }

    // The room page and the inspection drawer carry their own findings; toasts would
    // cover the drawer and repeat the same evidence.
    const localFeedback = Boolean(stage.roomSceneId || stage.inspect)

    for (const item of view.evidence) {
      if (!seenEvidenceIds.has(item.evidence_id)) {
        seenEvidenceIds.add(item.evidence_id)
        if (localFeedback) continue
        pushCallout({
          kind: 'evidence',
          eyebrow: '新证物入卷',
          title: `${item.evidence_id} · ${item.name}`,
          detail: EVIDENCE_KINDS[item.kind] ?? '案件证物',
        })
        audio.playSfx('evidence')
      }
    }

    for (const scene of view.scenes) {
      if (!seenSceneIds.has(scene.scene_id)) {
        seenSceneIds.add(scene.scene_id)
        if (localFeedback) continue
        pushCallout({
          kind: 'scene',
          eyebrow: '新区域开放',
          title: scene.name,
          detail: '可在顶部切换前往勘查',
        })
      }
    }

    if (
      !localFeedback &&
      lastPhase === 'INVESTIGATION' &&
      view.session.phase === 'DEEP_INVESTIGATION'
    ) {
      pushCallout({
        kind: 'phase',
        eyebrow: '案情深入',
        title: '关键线索已浮现',
        detail: '继续搜证或审讯嫌疑人核实矛盾',
      })
    }
    lastPhase = view.session.phase
  },
  { deep: false },
)

watch(
  () => game.notice,
  (notice) => {
    if (
      notice?.kind === 'success' &&
      (notice.text.includes('矛盾成立') ||
        notice.text.includes('承认') ||
        notice.text.includes('击破'))
    ) {
      pushCallout({
        kind: 'impact',
        eyebrow: '心理防线动摇',
        title: notice.text,
        detail: '',
      })
      audio.playSfx('impact')
    }
  },
)

watch(
  () => game.review?.accusation.verdict.category ?? null,
  (next, prev) => {
    if (!prev && next) {
      audio.playSfx('verdict')
    }
  },
)

onBeforeUnmount(() => {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
})
</script>

<template>
  <div class="feedback" role="status" aria-live="polite">
    <ElAlert
      v-if="game.notice && game.notice.context !== 'investigation'"
      :type="game.notice.kind"
      :title="game.notice.text"
      :closable="false"
    />
  </div>
  <!-- 审讯是全屏 ADV，右下角的战报会压住卷宗窄条；台词与立绘已经承担了同样的反馈。 -->
  <div
    v-if="callouts.length && stage.mode !== 'interrogation' && !stage.roomSceneId && !stage.inspect"
    class="callouts"
    aria-hidden="true"
  >
    <div v-for="item in callouts" :key="item.id" class="callout tm-panel" :data-kind="item.kind">
      <p class="callout-eyebrow">{{ item.eyebrow }}</p>
      <p class="callout-title">{{ item.title }}</p>
      <p v-if="item.detail" class="callout-detail">{{ item.detail }}</p>
    </div>
  </div>
</template>

<style scoped>
.callouts {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 1600;
  display: grid;
  gap: 8px;
  max-width: min(340px, calc(100vw - 32px));
  pointer-events: none;
}
.callout {
  padding: 10px 14px;
  border-left: 3px solid var(--tm-amber);
  box-shadow: 0 12px 28px rgb(0 0 0 / 50%);
  animation: callout-in var(--tm-motion-duration) ease-out;
}
.callout[data-kind='impact'] {
  border-left-color: var(--tm-crimson);
}
.callout-eyebrow {
  margin: 0;
  font-size: 0.75rem;
  letter-spacing: 0.12em;
  color: var(--tm-amber);
}
.callout[data-kind='impact'] .callout-eyebrow {
  color: var(--tm-crimson-text);
}
.callout-title {
  margin: 2px 0 0;
  font-weight: 600;
  color: var(--tm-paper);
}
.callout-detail {
  margin: 2px 0 0;
  font-size: 0.85rem;
  color: var(--tm-text-muted);
}
@keyframes callout-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .callout {
    animation: none;
  }
}
</style>
