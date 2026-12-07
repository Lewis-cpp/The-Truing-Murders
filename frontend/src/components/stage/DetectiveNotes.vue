<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { readStored, writeStored } from '../../composables/storage'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

const props = defineProps<{
  /** When true, docks beside the MurderBoard on wide viewports instead of floating over it. */
  docked?: boolean
}>()

const game = useGameStore()
const stage = useStageStore()

const asideEl = ref<HTMLElement | null>(null)
const textareaEl = ref<HTMLTextAreaElement | null>(null)
const draft = ref('')
const hasCaret = ref(false)
let returnTo: HTMLElement | null = null

const sessionId = computed(() => game.view?.session.session_id ?? null)
const evidenceItems = computed(() => game.view?.evidence ?? [])
const conflictCount = computed(() => {
  const seen = new Set<string>()
  for (const item of game.view?.timeline.items ?? []) {
    for (const refItem of item.known_conflicts) {
      const pair = [item.timeline_event_id, refItem.id].sort().join('::')
      seen.add(pair)
    }
  }
  return seen.size
})

function storageKey(id: string): string {
  return `tm_notes_${id}`
}

// Hydrate per-session notes whenever the active session changes.
watch(
  sessionId,
  (id) => {
    hasCaret.value = false
    draft.value = id ? (readStored(storageKey(id)) ?? '') : ''
  },
  { immediate: true },
)

// Auto-persist every note change under tm_notes_${session_id}.
watch(draft, (value) => {
  const id = sessionId.value
  if (id) writeStored(storageKey(id), value)
})

function close() {
  stage.toggleNotes(false)
}

function openTimeline() {
  stage.dossier = 'board'
}

function markCaret() {
  hasCaret.value = true
}

function insertEvidence(evidenceId: string, name: string) {
  const citation = `[${evidenceId} ${name}]`
  const el = textareaEl.value
  const current = draft.value
  if (
    hasCaret.value &&
    el &&
    typeof el.selectionStart === 'number' &&
    typeof el.selectionEnd === 'number'
  ) {
    const start = el.selectionStart
    const end = el.selectionEnd
    const prefix = current.slice(0, start)
    const suffix = current.slice(end)
    const needsSpace = prefix.length > 0 && !/[\s\n]$/.test(prefix)
    const inserted = `${needsSpace ? ' ' : ''}${citation}`
    draft.value = `${prefix}${inserted}${suffix}`
    const caret = prefix.length + inserted.length
    void nextTick(() => {
      el.focus()
      el.setSelectionRange(caret, caret)
    })
  } else {
    const needsBreak = current.length > 0 && !/\n$/.test(current)
    draft.value = `${current}${needsBreak ? '\n' : ''}${citation}`
    const caret = draft.value.length
    void nextTick(() => {
      if (el) {
        el.focus()
        el.setSelectionRange(caret, caret)
        hasCaret.value = true
      }
    })
  }
}

function onWindowKeydown(event: KeyboardEvent) {
  if (!stage.notesOpen || event.key !== 'Escape') return
  // Higher-priority modals handle Escape first.
  if (stage.settingsOpen || stage.prologueOpen || stage.dossier || stage.inspect) return
  event.preventDefault()
  close()
}

watch(
  () => stage.notesOpen,
  (open) => {
    if (open) {
      returnTo = document.activeElement as HTMLElement | null
      window.addEventListener('keydown', onWindowKeydown)
      void nextTick(() => {
        textareaEl.value?.focus()
      })
    } else {
      window.removeEventListener('keydown', onWindowKeydown)
      if (returnTo?.isConnected) returnTo.focus()
      returnTo = null
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onWindowKeydown)
  }
})
</script>

<template>
  <Transition name="notes-slide">
    <aside
      v-if="stage.notesOpen && game.view"
      id="detective-notes"
      ref="asideEl"
      class="notes-shell"
      :class="{ 'is-docked': props.docked }"
      data-testid="detective-notes"
      aria-label="案件随笔"
      @keydown.esc.stop="close"
    >
      <header class="notes-header">
        <div class="notes-tape tm-tape-label">
          <svg
            class="notes-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
          <h2 class="notes-title">案件随笔</h2>
        </div>

        <div class="notes-header-actions">
          <button
            type="button"
            class="notes-tab-link"
            data-testid="notes-open-timeline"
            @click="openTimeline"
          >
            冲突时间线
            <span v-if="conflictCount > 0" class="conflict-pill">{{ conflictCount }}</span>
          </button>
          <button
            type="button"
            class="notes-close"
            data-testid="close-notes"
            aria-label="收起案件随笔"
            @click="close"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
            <span class="sr-only">收起</span>
          </button>
        </div>
      </header>

      <div class="notes-sheet tm-parchment-card tm-torn-bottom">
        <div class="notes-label-row">
          <label for="detective-notes-textarea" class="notes-label">侦探手记</label>
          <span class="notes-saved" aria-live="polite">本地自动保存</span>
        </div>
        <textarea
          id="detective-notes-textarea"
          ref="textareaEl"
          v-model="draft"
          class="notes-textarea"
          data-testid="notes-textarea"
          rows="10"
          placeholder="记录可疑时间点、口供矛盾与推理草稿..."
          @focus="markCaret"
          @click="markCaret"
          @keyup="markCaret"
          @select="markCaret"
        />
      </div>

      <section class="notes-evidence" aria-label="插入已获证物">
        <p class="notes-evidence-head">
          <svg
            class="notes-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M12 5v14" />
            <path d="M5 12h14" />
          </svg>
          <span>插入已获证物引用</span>
        </p>

        <div v-if="evidenceItems.length" class="evidence-chips" data-testid="notes-evidence-chips">
          <button
            v-for="ev in evidenceItems"
            :key="ev.evidence_id"
            type="button"
            class="evidence-chip"
            :data-testid="`insert-evidence-${ev.evidence_id}`"
            @click="insertEvidence(ev.evidence_id, ev.name)"
          >
            <span class="chip-id">{{ ev.evidence_id }}</span>
            <span class="chip-name">{{ ev.name }}</span>
          </button>
        </div>
        <p v-else class="evidence-empty">尚未发现证物，勘查现场后可在此一键插入引用。</p>
      </section>
    </aside>
  </Transition>
</template>

<style scoped>
.notes-shell {
  position: fixed;
  top: 70px;
  right: 16px;
  bottom: 78px;
  z-index: 1480;
  box-sizing: border-box;
  width: min(368px, calc(100vw - 32px));
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  background: var(--tm-surface);
  border: 1px solid var(--tm-border);
  border-radius: 10px;
  box-shadow: var(--tm-shadow-paper);
  overflow-y: auto;
}

@media (min-width: 1120px) {
  .notes-shell.is-docked {
    position: sticky;
    top: 76px;
    right: auto;
    bottom: auto;
    z-index: 2;
    width: 100%;
    max-height: calc(100vh - 168px);
    align-self: start;
  }
}

.notes-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.notes-tape {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  background-color: var(--tm-tape);
  color: var(--tm-ink);
  border-radius: 2px;
  transform: rotate(-1.5deg);
  box-shadow: var(--tm-shadow-polaroid);
}

.notes-title {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 0.98rem;
  font-weight: 700;
  color: var(--tm-ink);
  line-height: 1.2;
}

.notes-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}

.notes-header-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.notes-tab-link {
  min-height: 44px;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font: inherit;
  font-size: 0.82rem;
  color: var(--tm-paper);
  background: var(--tm-cork-elevated);
  border: 1px solid var(--tm-border);
  border-radius: 6px;
  cursor: pointer;
  transition:
    border-color var(--tm-motion-duration),
    transform var(--tm-motion-duration);
}

.notes-tab-link:hover {
  border-color: var(--tm-amber);
}

.conflict-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--tm-crimson-solid);
  color: var(--tm-paper);
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
}

.notes-close {
  width: 44px;
  height: 44px;
  padding: 0;
  display: inline-grid;
  place-items: center;
  color: var(--tm-paper);
  background: var(--tm-cork-elevated);
  border: 1px solid var(--tm-border);
  border-radius: 6px;
  cursor: pointer;
  transition:
    border-color var(--tm-motion-duration),
    transform var(--tm-motion-duration);
}

.notes-close svg {
  width: 18px;
  height: 18px;
}

.notes-close:hover {
  border-color: var(--tm-amber);
}

.notes-sheet {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 240px;
  padding: 14px 14px 24px;
  background-color: var(--tm-parchment);
  color: var(--tm-ink);
  border: 1px solid var(--tm-parchment-edge);
  border-radius: 4px 4px 2px 2px;
  box-shadow: var(--tm-shadow-paper);
  clip-path: polygon(
    0 0,
    100% 0,
    100% calc(100% - 8px),
    96% 100%,
    91% calc(100% - 6px),
    86% 100%,
    80% calc(100% - 7px),
    74% 100%,
    68% calc(100% - 6px),
    62% 100%,
    56% calc(100% - 7px),
    50% 100%,
    44% calc(100% - 6px),
    38% 100%,
    32% calc(100% - 7px),
    26% 100%,
    20% calc(100% - 6px),
    14% 100%,
    8% calc(100% - 7px),
    3% 100%,
    0 calc(100% - 6px)
  );
}

.notes-label-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
  padding-bottom: 6px;
  border-bottom: 1px dashed var(--tm-parchment-muted);
}

.notes-label {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 0.9rem;
  font-weight: 700;
  color: var(--tm-ink);
}

.notes-saved {
  font-size: 0.75rem;
  color: var(--tm-parchment-muted);
}

.notes-textarea {
  box-sizing: border-box;
  width: 100%;
  flex: 1 1 auto;
  min-height: 200px;
  padding: 4px 2px;
  border: 0;
  border-radius: 2px;
  resize: vertical;
  font: inherit;
  font-size: 0.94rem;
  line-height: 30px;
  color: var(--tm-ink);
  background-color: transparent;
  background-image: repeating-linear-gradient(
    to bottom,
    transparent 0,
    transparent 29px,
    color-mix(in srgb, var(--tm-parchment-edge) 85%, transparent) 29px,
    color-mix(in srgb, var(--tm-parchment-edge) 85%, transparent) 30px
  );
}

.notes-textarea::placeholder {
  color: var(--tm-parchment-muted);
}

.notes-textarea:focus-visible {
  outline: 2px solid var(--tm-ink);
  outline-offset: 2px;
}

.notes-evidence {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  background: var(--tm-cork-elevated);
  border: 1px solid var(--tm-border);
  border-radius: 8px;
}

.notes-evidence-head {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.82rem;
  color: var(--tm-amber);
}

.evidence-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-height: 150px;
  overflow-y: auto;
}

.evidence-chip {
  min-height: 44px;
  padding: 6px 10px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  font: inherit;
  font-size: 0.82rem;
  color: var(--tm-paper);
  background: var(--tm-surface);
  border: 1px solid var(--tm-border);
  border-radius: 6px;
  cursor: pointer;
  text-align: left;
  transition:
    border-color var(--tm-motion-duration),
    transform var(--tm-motion-duration);
}

.evidence-chip:hover {
  border-color: var(--tm-amber);
  transform: translateY(-1px);
}

.chip-id {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--tm-tape);
  color: var(--tm-ink);
  font-size: 0.74rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.chip-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.evidence-empty {
  margin: 0;
  font-size: 0.82rem;
  color: var(--tm-text-muted);
}

.notes-slide-enter-active,
.notes-slide-leave-active {
  transition:
    transform var(--tm-motion-duration),
    opacity var(--tm-motion-duration);
}

.notes-slide-enter-from,
.notes-slide-leave-to {
  opacity: 0;
  transform: translateX(24px);
}

@media (prefers-reduced-motion: reduce) {
  .notes-tape,
  .evidence-chip:hover,
  .notes-slide-enter-from,
  .notes-slide-leave-to {
    transform: none;
  }
}
</style>
