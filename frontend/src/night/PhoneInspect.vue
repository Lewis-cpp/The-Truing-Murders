<script setup lang="ts">
import ArchiveStamp from './ArchiveStamp.vue'
import { ref, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { art, useNight } from './game'
import { interactionGain, useAudio } from '../composables/useAudio'
import CaseText from './CaseText.vue'
const emit = defineEmits<{ close: [] }>()
const g = useNight(),
  audio = useAudio()
const box = ref<HTMLDialogElement>(),
  key = ref<HTMLButtonElement>()
const step = ref(g.has('phone') ? 2 : 0)
const holding = ref(false),
  short = ref(false)
let timer: number | undefined, context: AudioContext | undefined
function tone(hz: number, length: number) {
  if (audio.muted.value || !window.AudioContext) return
  try {
    const ctx = (context ??= new AudioContext())
    const osc = ctx.createOscillator(),
      gain = ctx.createGain(),
      now = ctx.currentTime
    osc.frequency.value = hz
    gain.gain.setValueAtTime(0.07 * audio.volume.value * interactionGain, now)
    gain.gain.linearRampToValueAtTime(0, now + length)
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(now + length)
  } catch {
    /* Silent playback keeps the inspection usable. */
  }
}
function start(e: PointerEvent) {
  if (e.button !== 0 || holding.value) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  holding.value = true
  short.value = false
  timer = window.setTimeout(lift, 850)
}
function release() {
  if (!holding.value) return
  window.clearTimeout(timer)
  holding.value = false
  short.value = true
}
function lift() {
  window.clearTimeout(timer)
  holding.value = false
  step.value = 1
  tone(425, 0.23)
  void nextTick(() => key.value?.focus({ preventScroll: true }))
}
async function trace() {
  if (g.busy) return
  tone(760, 0.12)
  if (g.has('phone') || (await g.act('phone'))) step.value = 2
}
function close() {
  if (!g.busy) emit('close')
}
function onKey(e: KeyboardEvent) {
  if (e.key.toLowerCase() === 'q' && !e.repeat && !e.ctrlKey && !e.metaKey) close()
}
onMounted(() => box.value?.showModal())
onBeforeUnmount(() => {
  window.clearTimeout(timer)
  box.value?.close()
  void context?.close()
})
</script>
<template>
  <dialog
    ref="box"
    @keydown="onKey"
    @cancel.prevent="close"
    @click.self="close"
    aria-label="内线电话勘查"
  >
    <div class="station">
      <div class="photo">
        <img
          :src="art('night/phone')"
          alt="桌沿垂下黑色听筒，卷线接到三键电话机"
          draggable="false"
        />
        <button
          v-if="step === 0"
          aria-label="按住听筒"
          class="receiver"
          :class="{ holding }"
          data-testid="receiver"
          @pointerdown="start"
          @pointerup="release"
          @pointercancel="release"
          @lostpointercapture="release"
          @contextmenu.prevent
          @click="$event.detail === 0 && lift()"
        >
          <span>按住听筒</span>
        </button>
        <button
          v-if="step === 1"
          ref="key"
          class="trace"
          data-testid="trace"
          :disabled="g.busy"
          @click="trace"
        >
          <span>查询来电</span>
        </button>
      </div>
      <div class="notes">
        <header>
          所长办公室 / 现场勘查<button
            aria-label="关闭"
            data-testid="close-phone"
            :disabled="g.busy"
            @click="close"
          >
            ×
          </button>
        </header>
        <div v-if="step < 2" class="guide" aria-live="polite">
          <small>0{{ step + 1 }} ─── 02</small>
          <h2>{{ step ? '线路里只剩忙音' : '悬着的听筒' }}</h2>
          <p>
            {{
              step
                ? '听筒还连着线。机座右侧的按键可以向总机查询最近一通来电。'
                : '听筒垂在桌沿，线绷得很紧。凑近一点，听听另一头还有没有人。'
            }}
          </p>
          <div class="wave" :class="{ live: holding || step === 1 }" aria-hidden="true">
            <i
              v-for="i in 51"
              :key="i"
              :style="{
                height: 5 + Math.abs(Math.sin(i * 1.9) * Math.cos(i * 0.32)) * 31 + 'px',
                animationDelay: i * -0.035 + 's',
              }"
            ></i>
          </div>
          <p v-if="g.notice" role="status">{{ g.notice }}</p>
          <strong>{{
            step
              ? g.busy
                ? '正在查询…'
                : '点击机座右侧的查询键'
              : holding
                ? '正在听…'
                : short
                  ? '再试一次，按住直到圆环填满'
                  : '按住图中的听筒，听一听'
          }}</strong>
        </div>
        <template v-else>
          <div class="sheet" aria-live="polite">
            <ArchiveStamp exhibit="phone" /><small>澄明研究所 / 总机记录</small>
            <h2>最后一通电话</h2>
            <p><CaseText :text="g.textOf('phone').split('\n')[0]" /></p>
            <details open>
              <summary>回访笔录 · 外楼值班员</summary>
              <p v-for="(line, i) in g.textOf('phone').split('\n').slice(1)" :key="i">
                <CaseText :text="line" />
              </p>
            </details>
          </div>
          <button class="ng-btn gold" data-testid="phone-board" @click="g.boardCard(13)">
            已录入卷宗，点击查看
          </button>
        </template>
        <footer>
          <button @click="close">收起 Q</button
          ><button v-if="step === 2" @click="step = 0">重新检查</button>
        </footer>
      </div>
    </div>
  </dialog>
</template>
<style scoped src="./inspection.css"></style>
<style scoped>
img {
  width: 100%;
  height: 100%;
  display: block;
}
.photo button {
  position: absolute;
  padding: 0;
  cursor: pointer;
  touch-action: none;
  -webkit-touch-callout: none;
}
.receiver {
  left: 56%;
  top: 49%;
  width: 24%;
  height: 43%;
}
.trace {
  left: 50%;
  top: 20%;
  width: 12%;
  height: 8%;
}
.photo button:before,
.photo button:after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid #ffce81;
  background: radial-gradient(#ffe2a7 0 15%, #23180bc9 18%);
  box-shadow: 0 0 20px #e49a4166;
}
.photo button:after {
  width: 44px;
  height: 44px;
  background: none;
  border: 2px solid #ffe0a0;
  opacity: 0.4;
}
.photo button.holding:after {
  animation: ring 0.85s linear forwards;
  opacity: 1;
  border-width: 4px;
}
@keyframes ring {
  from {
    clip-path: inset(100% 0 0);
  }
  to {
    clip-path: inset(0);
  }
}
.photo span {
  position: absolute;
  top: 50%;
  right: calc(50% + 33px);
  transform: translateY(-50%);
  padding: 6px 12px;
  border: 1px solid #94724c;
  background: #12100ee6;
  white-space: nowrap;
  color: #ffe2af;
  font: 16px var(--song);
}
.trace span {
  right: auto;
  left: calc(50% + 32px);
}
.guide {
  margin: auto 0;
}
h2 {
  font-size: clamp(25px, 2.45vw, 40px);
  margin: 0.45em 0;
  letter-spacing: 0.06em;
}
p {
  line-height: 1.85;
  font-size: clamp(16px, 1.28vw, 21px);
  margin: 0.55em 0;
}
.guide p {
  color: #d3ccbd;
}
small,
strong {
  color: #ebb76b;
  letter-spacing: 0.11em;
}
.wave {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 64px;
  margin: 16px 0;
}
i {
  background: #dac29a;
  opacity: 0.38;
  width: 3px;
  transform: scaleY(0.24);
}
.live i {
  animation: pulse 0.6s alternate infinite;
}
@keyframes pulse {
  to {
    transform: scaleY(1);
    opacity: 1;
  }
}
@media (max-width: 760px), (max-height: 480px) {
  .wave {
    display: none;
  }
  .guide p {
    font-size: 15px;
  }
  .photo span {
    font-size: 13px;
    padding: 4px;
  }
  .trace span {
    left: auto;
    right: calc(50% + 25px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .live i,
  .sheet {
    animation: none;
  }
}
</style>
