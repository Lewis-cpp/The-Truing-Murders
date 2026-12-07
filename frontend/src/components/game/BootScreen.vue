<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { resumeBootAudio, startBootSoundtrack } from '../../world3d/spatialAudio'
import DetectiveMark from './DetectiveMark.vue'

const emit = defineEmits<{ complete: [] }>()
const leadInMs = 4200
const titleAtMs = 1806
const dissolveMs = 760
const endsAtMs = leadInMs + dissolveMs
const timing = {
  '--boot-lead-in': `${leadInMs}ms`,
  '--boot-title-delay': `${titleAtMs}ms`,
  '--boot-dissolve': `${dissolveMs}ms`,
}
let timer: ReturnType<typeof setTimeout>
let stopAudio: (() => void) | null = null
let startedAt = 0
let finished = false

async function tryAudio() {
  if (finished || stopAudio) return
  await resumeBootAudio()
  if (!finished && !stopAudio) {
    stopAudio = startBootSoundtrack(performance.now() - startedAt, titleAtMs, endsAtMs)
  }
}

function finish() {
  if (finished) return
  finished = true
  clearTimeout(timer)
  emit('complete')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') finish()
  else if (!event.repeat) void tryAudio()
}

onMounted(() => {
  startedAt = performance.now()
  timer = setTimeout(finish, endsAtMs + 200)
  window.addEventListener('click', tryAudio)
  window.addEventListener('keydown', onKeydown)
  void tryAudio()
})

onBeforeUnmount(() => {
  finished = true
  clearTimeout(timer)
  stopAudio?.()
  window.removeEventListener('click', tryAudio)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <section
    class="boot-screen"
    :style="timing"
    aria-label="游戏启动动画"
    data-testid="boot-screen"
    @animationend.self="finish"
  >
    <div class="shutter" aria-hidden="true" />
    <div class="boot-brand">
      <div class="boot-emblem">
        <DetectiveMark class="boot-mark" />
      </div>
      <h1>The Truing Murders</h1>
    </div>
    <button class="skip" type="button" data-testid="boot-skip" @click="finish">
      跳过动画 <kbd>Esc</kbd>
    </button>
  </section>
</template>

<style scoped>
.boot-screen {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: grid;
  place-items: center;
  overflow: hidden;
  background: #000;
  color: #eee5cf;
  animation: reveal-menu var(--boot-dissolve) ease-out var(--boot-lead-in) both;
}
.boot-brand {
  position: relative;
  display: grid;
  justify-items: center;
  text-align: center;
  padding: 20px;
}
.boot-emblem {
  width: min(42vw, 228px);
  animation: emblem-dissolve var(--boot-dissolve) cubic-bezier(0.35, 0, 0.62, 1) var(--boot-lead-in)
    both;
}
.boot-mark {
  animation: emblem var(--boot-lead-in) both;
}
@keyframes reveal-menu {
  0%,
  88% {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}
@keyframes emblem-dissolve {
  from {
    transform: scale(1);
    filter: blur(0);
    opacity: 1;
  }
  40% {
    opacity: 0.9;
  }
  88% {
    opacity: 0.04;
  }
  to {
    transform: scale(5);
    filter: blur(28px);
    opacity: 0;
  }
}
.boot-brand h1 {
  margin: 22px 0 0;
  font:
    600 clamp(1.3rem, 3.8vw, 2.8rem) / 1.15 Georgia,
    'Times New Roman',
    serif;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  animation: wordmark calc(var(--boot-lead-in) - var(--boot-title-delay)) ease
    var(--boot-title-delay) both;
}
.shutter {
  position: absolute;
  inset: 0;
  background:
    repeating-linear-gradient(0deg, #ddbd8522 0 1px, transparent 1px 5px),
    radial-gradient(ellipse at 50% 48%, #785b2b55, transparent 54%);
  animation: sweep var(--boot-lead-in) both;
}
.skip {
  position: absolute;
  right: max(24px, 5vw);
  bottom: max(24px, 5vh);
  animation: hide-skip var(--boot-lead-in) step-end forwards;
  padding: 8px 12px;
  border: 1px solid #9d8b63;
  background: #0c0e0e;
  color: inherit;
  cursor: pointer;
  font: inherit;
}
.skip kbd {
  margin-left: 4px;
  color: #c3aa73;
}
@keyframes emblem {
  0%,
  15% {
    opacity: 0;
    transform: scale(1.08);
    clip-path: inset(44% 0);
  }
  38% {
    opacity: 0.45;
  }
  88%,
  100% {
    opacity: 1;
    transform: scale(1);
    clip-path: inset(0);
  }
}
@keyframes wordmark {
  0% {
    opacity: 0;
    transform: translateY(8px);
  }
  54.4%,
  91.2% {
    opacity: 1;
    transform: translateY(0);
  }
  100% {
    opacity: 0;
    transform: translateY(0);
  }
}
@keyframes sweep {
  0%,
  12%,
  100% {
    opacity: 0;
  }
  38% {
    opacity: 0.6;
  }
  69% {
    opacity: 0.23;
  }
}
@keyframes hide-skip {
  to {
    visibility: hidden;
  }
}
@media (prefers-reduced-motion: reduce) {
  .boot-screen,
  .boot-mark,
  .boot-brand h1,
  .boot-emblem,
  .shutter,
  .skip {
    animation: none;
  }
}
</style>
