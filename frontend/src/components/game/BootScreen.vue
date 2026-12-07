<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { detectiveMark } from '../../assets/stageManifest'

const emit = defineEmits<{ complete: [] }>()
let timer: ReturnType<typeof setTimeout>
const ending = ref(false)

function finish() {
  clearTimeout(timer)
  emit('complete')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') finish()
}

onMounted(() => {
  timer = setTimeout(() => {
    ending.value = true
    timer = setTimeout(finish, 1000)
  }, 6250)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  clearTimeout(timer)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <section
    class="boot-screen"
    :class="{ 'is-ending': ending }"
    aria-label="游戏启动动画"
    data-testid="boot-screen"
    @animationend.self="finish"
  >
    <div class="shutter" aria-hidden="true" />
    <div class="boot-brand">
      <div class="boot-emblem">
        <img :src="detectiveMark" width="228" height="228" alt="" fetchpriority="high" />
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
  background: #070909;
  color: #eee5cf;
}
.boot-brand {
  position: relative;
  display: grid;
  justify-items: center;
  text-align: center;
  padding: 20px;
}
.boot-brand img {
  display: block;
  width: min(42vw, 228px);
  height: auto;
  aspect-ratio: 1;
  object-fit: contain;
  animation: emblem 5.3s both;
}
.boot-screen.is-ending {
  pointer-events: none;
  animation: boot-dissolve 850ms ease-in both;
}
.is-ending .boot-emblem {
  animation: emblem-dissolve 850ms cubic-bezier(0.35, 0, 0.62, 1) both;
}
.is-ending .skip {
  visibility: hidden;
}
@keyframes boot-dissolve {
  from {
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
  42% {
    opacity: 0.9;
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
  animation: wordmark 4.8s both;
}
.shutter {
  position: absolute;
  inset: 0;
  background:
    repeating-linear-gradient(0deg, #ddbd8522 0 1px, transparent 1px 5px),
    radial-gradient(ellipse at 50% 48%, #785b2b55, transparent 54%);
  animation: sweep 6.25s both;
}
.skip {
  position: absolute;
  right: max(24px, 5vw);
  bottom: max(24px, 5vh);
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
  68%,
  100% {
    opacity: 1;
    transform: scale(1);
    clip-path: inset(0);
  }
}
@keyframes wordmark {
  0%,
  43% {
    opacity: 0;
    transform: translateY(8px);
  }
  80%,
  100% {
    opacity: 1;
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
@media (prefers-reduced-motion: reduce) {
  .boot-brand img,
  .boot-brand h1,
  .boot-screen.is-ending,
  .is-ending .boot-emblem,
  .shutter {
    animation: none;
  }
}
</style>
