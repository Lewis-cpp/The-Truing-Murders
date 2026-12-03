<script setup lang="ts">
// The minimal exploration HUD: three icons top-left, where you are and what to do top-right,
// a crosshair, the [E] prompt, a caption line and the evidence hotbar along the bottom.
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElButton, ElTag } from 'element-plus'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'
import { stateLabel } from '../../assets/stageManifest'
import { REGION_LABELS, type RegionId } from '../../world3d/floorplan'

const game = useGameStore()
const stage = useStageStore()
const session = computed(() => game.view!.session)
const phases: Record<string, string> = {
  INVESTIGATION: '调查',
  DEEP_INVESTIGATION: '深入调查',
  INTERROGATION: '审讯',
  ACCUSATION: '指控',
  REVIEW: '复盘',
  FINISHED: '已结束',
}
const savedAt = computed(() => new Date(session.value.saved_at).toLocaleString('zh-CN'))
const exploring = computed(() => stage.mode === 'scene')
const progress = computed(() => {
  const actions = (game.view?.scenes ?? []).flatMap((s) => s.actions)
  return { done: actions.filter((a) => a.completed).length, total: actions.length }
})
const canAccuse = computed(() => session.value.available_actions.includes('OPEN_ACCUSATION'))

/** What the crosshair rests on, as a prompt and a tone (ready / blocked). */
const prompt = computed<{ text: string; tone: 'ready' | 'blocked' } | null>(() => {
  const view = game.view
  const id = stage.target
  if (!view || !id || !exploring.value) return null
  const [kind, key] = id.split(':')
  if (kind === 'npc') {
    const npc = view.npcs.find((n) => n.npc_id === key)
    if (!npc) return null
    return npc.is_contactable
      ? { text: `[E] 询问 ${npc.name} · 状态：${stateLabel(npc.display_state)}`, tone: 'ready' }
      : { text: `${npc.name} · 暂不可交谈`, tone: 'blocked' }
  }
  if (kind === 'door') {
    const scene = view.scenes.find((s) => s.scene_id === key)
    const name = scene?.name ?? REGION_LABELS[key as RegionId] ?? key
    if (!scene) return { text: `🔒 ${name}门禁已锁 · 需在现场获取前置线索`, tone: 'blocked' }
    return stage.openDoors.includes(key)
      ? { text: `[E] 关上${name}门`, tone: 'ready' }
      : { text: `[E] 推开${name}门`, tone: 'ready' }
  }
  const action = view.scenes.flatMap((s) => s.actions).find((a) => a.action_id === key)
  if (!action) return null
  if (action.completed) return { text: `[E] 复看 · ${action.label}`, tone: 'ready' }
  if (!action.enabled)
    return {
      text: `🔒 ${action.label}${action.disabled_reason ? ` · ${action.disabled_reason}` : ''}`,
      tone: 'blocked',
    }
  return { text: `[E] ${action.label}`, tone: 'ready' }
})

// Captions fade after 3.5 s; a newer line replaces the old one at once.
const captionText = ref<string | null>(null)
let captionTimer: ReturnType<typeof setTimeout> | null = null
watch(
  () => stage.caption,
  (next) => {
    if (!next) return
    captionText.value = next.text
    if (captionTimer) clearTimeout(captionTimer)
    captionTimer = setTimeout(() => (captionText.value = null), 3500)
  },
)
onBeforeUnmount(() => captionTimer && clearTimeout(captionTimer))

const peek = computed(
  () => game.view?.evidence.find((e) => e.evidence_id === stage.peekEvidenceId) ?? null,
)
const peekEl = ref<HTMLElement | null>(null)
watch(peek, (now) => now && void nextTick(() => peekEl.value?.focus()))
</script>

<template>
  <div class="explore-hud">
    <nav class="hud-icons" aria-label="探索工具">
      <button
        type="button"
        class="icon-btn"
        data-testid="open-settings"
        aria-label="设置"
        title="设置"
        @click="stage.settingsOpen = true"
      >
        <span aria-hidden="true">⚙</span>
      </button>
      <button
        type="button"
        class="icon-btn"
        data-testid="dossier-evidence"
        :aria-label="
          game.view?.evidence.length ? `侦探卷宗 证物 ${game.view.evidence.length}` : '侦探卷宗'
        "
        title="侦探卷宗 [Tab]"
        aria-controls="dossier"
        :aria-expanded="stage.dossier !== null"
        @click="stage.toggleDossier(stage.dossier ?? 'evidence')"
      >
        <span aria-hidden="true">📖</span>
        <span v-if="game.view?.evidence.length" class="badge">{{ game.view.evidence.length }}</span>
      </button>
      <button
        v-if="stage.world3d && exploring"
        type="button"
        class="icon-btn"
        data-testid="open-floorplan"
        aria-label="平面图与勘查记录"
        title="平面图与勘查记录 [M]"
        aria-controls="floorplan"
        :aria-expanded="stage.floorplanOpen"
        @click="stage.floorplanOpen = !stage.floorplanOpen"
      >
        <span aria-hidden="true">🗺</span>
      </button>
    </nav>

    <section class="status tm-panel" aria-label="当前状态">
      <p class="where">
        <span class="room">{{ exploring ? stage.regionLabel : session.title }}</span>
        <ElTag size="small" data-testid="phase">{{ phases[session.phase] }}</ElTag>
      </p>
      <p v-if="exploring" class="goal">
        探索{{ stage.regionLabel }} · 勘查 {{ progress.done }}/{{ progress.total }} · 证物
        {{ game.view?.evidence.length ?? 0 }}
      </p>
      <p class="saved">已自动保存于 {{ savedAt }} · 存档版本 {{ session.state_version }}</p>
      <ElButton
        v-if="(exploring || stage.mode === 'interrogation') && canAccuse"
        type="danger"
        size="small"
        data-testid="open-accusation"
        :disabled="game.busy"
        @click="game.openAccusation()"
      >
        发起指控{{ stage.world3d ? ' [F]' : '' }}
      </ElButton>
    </section>

    <template v-if="stage.world3d && exploring">
      <div class="crosshair" :data-tone="prompt?.tone" aria-hidden="true" />
      <p v-if="prompt" class="prompt" :data-tone="prompt.tone" aria-hidden="true">
        {{ prompt.text }}
      </p>
      <p v-else-if="!stage.pointerLocked" class="hint" aria-hidden="true">
        点击画面进入第一人称 · WASD 移动 · 拖拽环顾 · E 交互 · T 手电 · M 平面图
      </p>
    </template>
    <p v-if="captionText && exploring" class="caption" aria-hidden="true">{{ captionText }}</p>

    <ol v-if="exploring && game.view?.evidence.length" class="hotbar" aria-label="证物快捷槽">
      <li v-for="(item, i) in game.view.evidence" :key="item.evidence_id">
        <button
          type="button"
          class="slot"
          :data-testid="`hotbar-${item.evidence_id}`"
          :title="item.name"
          @click="stage.peekEvidenceId = item.evidence_id"
        >
          <span v-if="i < 9" class="key">{{ i + 1 }}</span>
          {{ item.evidence_id }}
          <span class="sr-only">复看 {{ item.name }}</span>
        </button>
      </li>
    </ol>

    <div v-if="peek" class="peek-backdrop" @click.self="stage.peekEvidenceId = null">
      <article
        ref="peekEl"
        class="peek tm-panel"
        data-testid="evidence-peek"
        role="dialog"
        aria-modal="true"
        :aria-label="`${peek.evidence_id} ${peek.name}`"
        tabindex="-1"
        @keydown.esc="stage.peekEvidenceId = null"
      >
        <p class="eyebrow">证物复看</p>
        <h2 class="peek-title">{{ peek.evidence_id }} · {{ peek.name }}</h2>
        <p>{{ peek.content }}</p>
        <p class="source">来源：{{ peek.source.label }}</p>
        <ElButton size="small" data-testid="close-peek" @click="stage.peekEvidenceId = null">
          收起
        </ElButton>
      </article>
    </div>
  </div>
</template>

<style scoped>
.hud-icons {
  position: fixed;
  top: 14px;
  left: 14px;
  z-index: 1400;
  display: flex;
  gap: 8px;
}
.icon-btn {
  position: relative;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  font-size: 1.25rem;
  color: var(--tm-paper);
  background: color-mix(in srgb, var(--tm-surface) 92%, transparent);
  border: 1px solid var(--tm-border);
  border-radius: 8px;
  cursor: pointer;
}
.icon-btn[aria-expanded='true'] {
  border-color: var(--tm-amber);
}
.badge {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 18px;
  padding: 0 4px;
  border-radius: 9px;
  font-size: 0.7rem;
  line-height: 18px;
  color: var(--tm-ink);
  background: var(--tm-amber);
}
.status {
  position: fixed;
  top: 14px;
  right: 14px;
  z-index: 1300;
  max-width: min(360px, calc(100vw - 200px));
  display: grid;
  gap: 4px;
  justify-items: end;
  text-align: right;
  background: color-mix(in srgb, var(--tm-surface) 94%, transparent);
}
.status p {
  margin: 0;
}
.where {
  display: flex;
  align-items: center;
  gap: 8px;
}
.room {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.05rem;
}
.goal {
  color: var(--tm-paper);
  font-size: 0.85rem;
}
.saved {
  color: var(--tm-text-muted);
  font-size: 0.72rem;
}
.crosshair {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: 1100;
  width: 4px;
  height: 4px;
  margin: -2px 0 0 -2px;
  border-radius: 50%;
  background: var(--tm-paper);
  pointer-events: none;
  transition:
    width var(--tm-motion-duration),
    height var(--tm-motion-duration),
    margin var(--tm-motion-duration);
}
.crosshair[data-tone] {
  width: 18px;
  height: 18px;
  margin: -9px 0 0 -9px;
  background: transparent;
  border: 2px solid var(--tm-amber);
}
.crosshair[data-tone='blocked'] {
  border: 2px dashed var(--tm-crimson-text);
}
.prompt,
.hint,
.caption {
  position: fixed;
  left: 50%;
  z-index: 1100;
  transform: translateX(-50%);
  max-width: calc(100vw - 32px);
  box-sizing: border-box;
  margin: 0;
  padding: 6px 14px;
  border-radius: 6px;
  text-align: center;
  pointer-events: none;
  background: color-mix(in srgb, var(--tm-ink) 92%, transparent);
  border: 1px solid var(--tm-border);
}
.prompt {
  top: calc(50% + 28px);
}
.prompt[data-tone='blocked'] {
  color: var(--tm-crimson-text);
}
.hint {
  bottom: 84px;
  color: var(--tm-text-muted);
  font-size: 0.82rem;
}
.caption {
  bottom: 124px;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
}
.hotbar {
  position: fixed;
  bottom: 14px;
  left: 50%;
  z-index: 1200;
  transform: translateX(-50%);
  max-width: calc(100vw - 32px);
  box-sizing: border-box;
  margin: 0;
  padding: 6px;
  list-style: none;
  display: flex;
  gap: 6px;
  overflow-x: auto;
  background: color-mix(in srgb, var(--tm-ink) 88%, transparent);
  border: 1px solid var(--tm-border);
  border-radius: 8px;
}
.slot {
  position: relative;
  min-width: 48px;
  height: 40px;
  font: inherit;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  color: var(--tm-paper);
  background: var(--tm-surface);
  border: 1px solid var(--tm-border);
  border-radius: 5px;
  cursor: pointer;
}
.key {
  position: absolute;
  top: 1px;
  left: 4px;
  font-size: 0.62rem;
  color: var(--tm-amber);
}
.peek-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1700;
  display: grid;
  place-items: center;
  padding: 16px;
  background: color-mix(in srgb, var(--tm-ink) 60%, transparent);
}
.peek {
  box-sizing: border-box;
  width: min(480px, 100%);
}
.peek-title {
  margin: 4px 0 8px;
  font-size: 1.1rem;
}
</style>
