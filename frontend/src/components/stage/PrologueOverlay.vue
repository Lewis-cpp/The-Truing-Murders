<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElButton } from 'element-plus'
import { useAudio } from '../../composables/useAudio'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

const game = useGameStore()
const stage = useStageStore()
const audio = useAudio()

const sentences = computed(() => {
  const raw = (game.view?.intro_text ?? '').trim()
  if (!raw) return []
  const parts = raw
    .split(/(?<=[。！？])/)
    .map((part) => part.trim())
    .filter(Boolean)
  return parts.length ? parts : [raw]
})

const index = ref(0)
const shown = ref(0)
let timer: ReturnType<typeof setInterval> | null = null

const currentSentence = computed(() => sentences.value[index.value] ?? '')
const isLast = computed(() => index.value >= sentences.value.length - 1)
const typing = computed(() => shown.value < currentSentence.value.length)
const visibleText = computed(() => currentSentence.value.slice(0, shown.value))

function stopTimer() {
  if (timer !== null) {
    clearInterval(timer)
    timer = null
  }
}

function instantDisplay(): boolean {
  if (typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)) return true
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

function startSentence() {
  stopTimer()
  const full = currentSentence.value
  if (!full || instantDisplay()) {
    shown.value = full.length
    return
  }
  shown.value = 0
  timer = setInterval(() => {
    shown.value += 1
    if (shown.value >= full.length) stopTimer()
  }, 28)
}

function advance() {
  audio.unlock()
  if (typing.value) {
    stopTimer()
    shown.value = currentSentence.value.length
    return
  }
  if (!isLast.value) {
    index.value += 1
    startSentence()
    return
  }
  stage.dismissPrologue()
}

function skip() {
  audio.unlock()
  stopTimer()
  stage.dismissPrologue()
}

function onKeydown(event: KeyboardEvent) {
  if (!stage.prologueOpen) return
  if (event.key === 'Escape') {
    event.preventDefault()
    skip()
    return
  }
  const tag = (event.target as HTMLElement | null)?.tagName
  if ((event.key === 'Enter' || event.key === ' ') && tag !== 'BUTTON') {
    event.preventDefault()
    advance()
  }
}

watch(
  () => stage.prologueOpen,
  (open) => {
    if (open) {
      index.value = 0
      startSentence()
      window.addEventListener('keydown', onKeydown)
    } else {
      stopTimer()
      window.removeEventListener('keydown', onKeydown)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  stopTimer()
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeydown)
  }
})
</script>

<template>
  <section
    v-if="stage.prologueOpen && game.view"
    data-testid="prologue-overlay"
    class="prologue-overlay"
    role="dialog"
    aria-modal="true"
    aria-label="开场序章"
  >
    <div class="prologue-box tm-panel">
      <header class="prologue-head">
        <div>
          <p class="eyebrow">序章 · 案发当晚</p>
          <h2 class="prologue-title">{{ game.view.session.title }}</h2>
        </div>
        <span class="prologue-step" aria-hidden="true">
          {{ index + 1 }} / {{ sentences.length }}
        </span>
      </header>
      <p class="prologue-line">
        <span class="sr-only">{{ currentSentence }}</span>
        <span aria-hidden="true">{{ visibleText }}</span>
      </p>
      <footer class="prologue-actions">
        <ElButton type="primary" data-testid="prologue-next" @click="advance">
          {{ typing ? '显示整句' : isLast ? '进入档案室' : '继续' }}
        </ElButton>
        <ElButton data-testid="prologue-skip" @click="skip">跳过序章</ElButton>
      </footer>
    </div>
  </section>
</template>

<style scoped>
.prologue-overlay {
  position: fixed;
  inset: 0;
  z-index: 1800;
  display: grid;
  place-items: end center;
  padding: 24px 16px 48px;
  background: color-mix(in srgb, var(--tm-ink) 76%, transparent);
}
.prologue-box {
  box-sizing: border-box;
  width: 100%;
  max-width: 720px;
  padding: 20px 24px;
  box-shadow: 0 18px 48px rgb(0 0 0 / 60%);
}
.prologue-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 12px;
}
.prologue-title {
  margin: 4px 0 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.4rem;
}
.prologue-step {
  color: var(--tm-amber);
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
}
.prologue-line {
  margin: 0 0 18px;
  min-height: 3.4em;
  font-size: 1.05rem;
  line-height: 1.75;
  color: var(--tm-paper);
}
.prologue-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.prologue-actions .el-button + .el-button {
  margin-left: 0;
}
</style>
