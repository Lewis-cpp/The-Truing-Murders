<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { backdropSpecFor } from '../../assets/stageManifest'
import { useAtmosphereCanvas } from '../../composables/useAtmosphereCanvas'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

const game = useGameStore()
const stage = useStageStore()
const caseId = computed(() => game.view?.session.case_id ?? null)
const key = computed(() => {
  if (stage.prologueOpen) return 'cover'
  if (stage.mode === 'scene') return stage.sceneId ?? 'cover'
  if (stage.mode === 'interrogation' || stage.mode === 'accusation') return 'interrogation'
  return 'cover'
})
const spec = computed(() => backdropSpecFor(caseId.value, key.value))
const failed = reactive<Record<string, boolean>>({})
const canvas = ref<HTMLCanvasElement | null>(null)
const parallax = reactive({ x: 0, y: 0 })

let reducedMotion = false
let motionMq: MediaQueryList | null = null
let finePointer = false

function markFailed(src?: string) {
  if (src) failed[src] = true
}

function resetParallax() {
  parallax.x = 0
  parallax.y = 0
}

function onPointerMove(event: PointerEvent) {
  if (reducedMotion || !finePointer || !window.innerWidth || !window.innerHeight) return
  const nx = event.clientX / window.innerWidth - 0.5
  const ny = event.clientY / window.innerHeight - 0.5
  parallax.x = Math.max(-10, Math.min(10, Number((-nx * 20).toFixed(2))))
  parallax.y = Math.max(-6, Math.min(6, Number((-ny * 12).toFixed(2))))
}

function onMotionChange(event: MediaQueryListEvent) {
  reducedMotion = event.matches
  if (reducedMotion) resetParallax()
}

useAtmosphereCanvas(canvas, () => spec.value.atmosphere)

onMounted(() => {
  if (typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)) return
  motionMq = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null
  reducedMotion = motionMq?.matches ?? false
  finePointer = window.matchMedia?.('(pointer: fine)').matches ?? false
  motionMq?.addEventListener('change', onMotionChange)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  document.addEventListener('mouseleave', resetParallax)
})

onBeforeUnmount(() => {
  if (typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)) return
  motionMq?.removeEventListener('change', onMotionChange)
  window.removeEventListener('pointermove', onPointerMove)
  document.removeEventListener('mouseleave', resetParallax)
})
</script>

<template>
  <!-- Decoration only: the layers crossfade when the stage changes. -->
  <div
    class="backdrop"
    aria-hidden="true"
    :style="{ '--px': `${parallax.x}px`, '--py': `${parallax.y}px` }"
  >
    <Transition name="backdrop-fade">
      <div
        :key="`${caseId ?? 'lobby'}:${key}`"
        class="layer"
        :data-stage="key"
        :data-atmosphere="spec.atmosphere ?? 'none'"
        :style="{ background: spec.fallback }"
      >
        <div v-if="spec.image && !failed[spec.image]" class="art-wrap">
          <img
            class="art"
            :src="spec.image"
            :style="{ objectPosition: spec.position ?? '50% 50%' }"
            alt=""
            decoding="async"
            @error="markFailed(spec.image)"
          />
        </div>
        <div v-if="spec.leftScrim" class="left-scrim" />
        <div v-if="spec.atmosphere === 'rain'" class="mist" />
        <div v-if="spec.atmosphere === 'spotlight'" class="spotlight" />
        <template v-if="spec.atmosphere === 'warm-lamp'">
          <div class="lamp-glow" />
          <div class="terminal-led" />
        </template>
        <template v-if="spec.atmosphere === 'copier'">
          <div class="copier-led" />
          <div class="counter-glow" />
        </template>
        <template v-if="spec.atmosphere === 'datacenter'">
          <div class="rack-glow" />
          <div class="data-lamp" />
        </template>
        <template v-if="spec.atmosphere === 'alarm'">
          <div class="alarm-led" />
          <div class="duty-lamp" />
        </template>
      </div>
    </Transition>
    <canvas ref="canvas" class="fx-canvas" />
    <div class="vignette" />
    <div class="grain" />
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  background: var(--tm-ink);
  pointer-events: none;
}
.layer,
.art-wrap,
.fx-canvas {
  position: absolute;
  inset: 0;
}
.art-wrap {
  transform: translate3d(var(--px, 0px), var(--py, 0px), 0);
  transition: transform 600ms ease-out;
  will-change: transform;
}
.art {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transform-origin: 55% 45%;
  animation: stage-drift calc(var(--tm-motion-duration) * 45) ease-in-out infinite alternate;
}
@keyframes stage-drift {
  from {
    transform: scale(1.04);
  }
  to {
    transform: scale(1.075);
  }
}
.left-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--tm-ink) 72%, transparent) 0%,
    color-mix(in srgb, var(--tm-ink) 42%, transparent) 36%,
    transparent 68%
  );
}
.mist,
.mist::after {
  position: absolute;
  inset: 0 -25%;
  pointer-events: none;
}
.mist {
  background:
    radial-gradient(ellipse 46% 24% at 24% 86%, rgb(164 188 216 / 14%), transparent 72%),
    radial-gradient(ellipse 52% 22% at 72% 76%, rgb(154 178 208 / 11%), transparent 70%);
  animation: mist-drift calc(var(--tm-motion-duration) * 58) ease-in-out infinite alternate;
}
.mist::after {
  content: '';
  background: radial-gradient(ellipse 42% 28% at 54% 44%, rgb(146 172 204 / 10%), transparent 72%);
  animation: mist-drift-rev calc(var(--tm-motion-duration) * 72) ease-in-out infinite alternate;
}
@keyframes mist-drift {
  from {
    transform: translateX(-4%);
    opacity: 0.7;
  }
  to {
    transform: translateX(4%);
    opacity: 1;
  }
}
@keyframes mist-drift-rev {
  from {
    transform: translateX(3.5%);
  }
  to {
    transform: translateX(-3.5%);
  }
}
.spotlight {
  position: absolute;
  inset: -4% -6%;
  transform-origin: 64% 26%;
  background:
    radial-gradient(
      ellipse 30% 68% at 64% 28%,
      color-mix(in srgb, var(--tm-paper) 12%, transparent),
      transparent 72%
    ),
    radial-gradient(
      ellipse 18% 40% at 64% 30%,
      color-mix(in srgb, var(--tm-amber) 6%, transparent),
      transparent 68%
    );
  animation: spotlight-sway 7s ease-in-out infinite alternate;
}
@keyframes spotlight-sway {
  from {
    transform: rotate(-1.6deg);
    opacity: 0.8;
  }
  to {
    transform: rotate(1.6deg);
    opacity: 1;
  }
}
.lamp-glow {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 34% 40% at 64% 55%,
    color-mix(in srgb, var(--tm-amber) 14%, transparent),
    color-mix(in srgb, var(--tm-amber) 4%, transparent) 48%,
    transparent 72%
  );
  animation: lamp-flicker 8s ease-in-out infinite;
}
@keyframes lamp-flicker {
  0%,
  100% {
    opacity: 0.82;
  }
  38% {
    opacity: 1;
  }
  62% {
    opacity: 0.78;
  }
  64% {
    opacity: 0.64;
  }
  66% {
    opacity: 0.96;
  }
}
.terminal-led {
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse 4% 6% at 87.5% 51%, rgb(120 196 255 / 32%), transparent 70%);
  animation: led-pulse 3.2s ease-in-out infinite alternate;
}
.copier-led {
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse 8% 10% at 80% 62%, rgb(110 190 140 / 30%), transparent 70%);
  animation: led-pulse 2.8s ease-in-out infinite alternate;
}
.counter-glow {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 22% 24% at 60% 59%,
    color-mix(in srgb, var(--tm-amber) 14%, transparent),
    transparent 72%
  );
  animation: light-breathe 6s ease-in-out infinite alternate;
}
.rack-glow {
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse 38% 36% at 72% 54%, rgb(90 150 230 / 20%), transparent 72%);
  animation: light-breathe 5.5s ease-in-out infinite alternate;
}
.data-lamp {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 22% 26% at 90% 60%,
    color-mix(in srgb, var(--tm-amber) 22%, transparent),
    transparent 72%
  );
  animation: lamp-flicker 9s ease-in-out infinite;
}
.alarm-led {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 14% 18% at 64% 36%,
    color-mix(in srgb, var(--tm-crimson) 34%, transparent),
    transparent 70%
  );
  animation: led-pulse 1.9s ease-in-out infinite alternate;
}
.duty-lamp {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 28% 34% at 75% 57%,
    color-mix(in srgb, var(--tm-amber) 26%, transparent),
    transparent 72%
  );
  animation: lamp-flicker 8.5s ease-in-out infinite;
}
@keyframes light-breathe {
  from {
    opacity: 0.7;
  }
  to {
    opacity: 1;
  }
}
@keyframes led-pulse {
  from {
    opacity: 0.35;
  }
  to {
    opacity: 1;
  }
}
.fx-canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 84% 78% at 52% 44%,
    transparent 44%,
    rgb(10 13 18 / 74%) 100%
  );
}
.grain {
  position: absolute;
  inset: 0;
  opacity: 0.035;
  mix-blend-mode: overlay;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160' viewBox='0 0 160 160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E");
}
.backdrop-fade-enter-active,
.backdrop-fade-leave-active {
  /* A room change reads as a slow light change; still zero under reduced motion. */
  transition: opacity calc(var(--tm-motion-duration) * 2.5);
}
.backdrop-fade-enter-from,
.backdrop-fade-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .art-wrap,
  .art,
  .mist,
  .mist::after,
  .spotlight,
  .lamp-glow,
  .terminal-led,
  .copier-led,
  .counter-glow,
  .rack-glow,
  .data-lamp,
  .alarm-led,
  .duty-lamp {
    animation: none !important;
    transition: none !important;
    transform: none !important;
  }
}
</style>
