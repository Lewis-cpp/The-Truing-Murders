<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { useNight, art, P, roomNames } from './game'
import BoardIcon from './BoardIcon.vue'
import PhoneInspect from './PhoneInspect.vue'
import EvidenceInspect from './EvidenceInspect.vue'
const evidence = ref('')
import PaperInspect from './PaperInspect.vue'
import { setupFieldAudio } from './fieldAudio'
const paper = ref<'books' | 'report'>()
const phoneOpen = ref(false)
defineOptions({ name: 'NightRoom' })
const g = useNight()
// Coordinates stay relative to the uncropped painting, including in portrait mode.
type Spot = [string, string, number, number, number, number]
const rooms: Spot[][] = [
  [
    ['phone', '悬挂的听筒', 34, 76, 8, 22],
    ['packet', '桌上的文件', 48, 51, 19, 11],
    ['frame', '旧相框', 79, 43, 11, 19],
    ['assistant', '桌角便笺', 61, 54, 8, 8],
    ['echo', '内线电话', 20, 52, 12, 13],
    ['reply', '信函', 15, 43, 11, 7],
    ['chat', '手机', 68, 50, 6, 9],
  ],
  [
    ['video', '监控终端', 82, 44, 10, 12],
    ['after', '当晚录像', 91, 57, 10, 12],
    ['job', '夜班表', 70, 28, 11, 25],
    ['first', '交班簿', 22, 78, 32, 17],
    ['call', '录音机', 50, 73, 9, 17],
  ],
  [
    ['books', '实验记录本', 30, 78, 32, 16],
    ['sum', '耗材登记表', 74, 80, 30, 16],
    ['diff', '两份用量表', 55, 84, 7, 10],
    ['checksale', '收货单', 52, 61, 15, 9],
    ['money', '办公电脑', 78, 48, 13, 16],
  ],
  [
    ['guard', '值班电话', 15, 74, 9, 18],
    ['attendance', '巡检表', 90, 33, 10, 25],
    ['expert', '配电设备', 61, 34, 20, 26],
    ['visit', '白班记录', 50, 81, 32, 16],
    ['verify', '值班组通讯录', 89, 77, 15, 15],
  ],
]
const n = g.s.room
setupFieldAudio(n)
const pinned = ref(false)
const blocked = computed(() => Boolean(g.modal || evidence.value || paper.value || phoneOpen.value))
const reveal = computed(() => !blocked.value && pinned.value)
const nearby = ref('')
function release() {
  nearby.value = ''
}
function tab(e: KeyboardEvent) {
  if (
    e.key !== 'Tab' ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    e.shiftKey ||
    e.isComposing ||
    blocked.value
  )
    return
  e.preventDefault()
  if (!e.repeat) pinned.value = !pinned.value
}
watch(blocked, release)
onMounted(() => {
  window.addEventListener('keydown', tab)
  window.addEventListener('blur', release)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', tab)
  window.removeEventListener('blur', release)
})
function approach(e: PointerEvent) {
  if (e.pointerType === 'touch' || blocked.value) return
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  let distance = 40
  let nearest = ''
  for (const [id, , x, y, w, h] of spots.value) {
    const dx = Math.max(
      0,
      Math.abs(e.clientX - rect.left - (x * rect.width) / 100) - (w * rect.width) / 200,
    )
    const dy = Math.max(
      0,
      Math.abs(e.clientY - rect.top - (y * rect.height) / 100) - (h * rect.height) / 200,
    )
    const d = Math.hypot(dx, dy)
    if (d < distance) {
      distance = d
      nearest = id
    }
  }
  nearby.value = nearest
}
function report(kind: 'report' | 'power') {
  if (kind === 'report') paper.value = kind
  else evidence.value = kind
}
const src = art('night/' + roomNames[n])
const queued = (id: string) => g.s.queue.includes(id)
const done = (id: string) => (id === 'frame' ? g.s.opened.includes(1) : g.has(id))
const spots = computed(() =>
  rooms[n].filter(([id]) => done(id) || queued(id) || id === 'frame' || g.can(id)),
)
const review = computed(() =>
  spots.value.some(([id]) =>
    [
      'echo',
      'reply',
      'chat',
      'after',
      'diff',
      'checksale',
      'money',
      'visit',
      'expert',
      'verify',
    ].includes(id),
  ),
)
async function inspect(id: string) {
  if (g.busy || blocked.value) return
  if (id === 'phone') {
    phoneOpen.value = true
    return
  }
  if (['video', 'after', 'frame', 'call', 'packet', 'sum', 'diff', 'chat'].includes(id)) {
    evidence.value = id
    return
  }
  if (id === 'books') {
    paper.value = 'books'
    return
  }
  if (g.can(id) && !(await g.act(id))) return
  if (queued(id)) {
    g.toast('已联系对方，回复将补入卷宗。先去核对其他地方的线索。')
    return
  }
  if (g.has(id)) evidence.value = id
}
</script>
<template>
  <main class="scene-night" :style="{ '--photo': 'url(' + src + ')' }">
    <EvidenceInspect v-if="evidence" :id="evidence" @close="evidence = ''" />
    <PaperInspect v-if="paper" :kind="paper" @close="paper = undefined" />
    <PhoneInspect v-if="phoneOpen" @close="phoneOpen = false" />
    <div class="scene-pan">
      <div
        class="scene-photo"
        :class="{ reveal }"
        @pointermove="approach"
        @pointerleave="nearby = ''"
      >
        <img :src="src" :alt="P[n]" draggable="false" />
        <button
          v-for="[id, label, x, y, w, h] in spots"
          :key="id"
          :disabled="g.busy"
          :data-testid="'spot-' + id"
          :aria-label="label"
          :style="{
            left: x + '%',
            top: y + '%',
            width: w + '%',
            height: h + '%',
            '--size': 10000 / w + '% ' + 10000 / h + '%',
            '--origin':
              ((x - w / 2) / (100 - w)) * 100 + '% ' + ((y - h / 2) / (100 - h)) * 100 + '%',
          }"
          class="spot"
          :class="{ near: nearby === id, done: done(id), queued: queued(id), reverse: x > 64 }"
          @click="inspect(id)"
        >
          <span
            ><i>{{ done(id) ? '✓' : queued(id) ? '…' : '' }}</i
            ><b>{{ label }}</b></span
          >
        </button>
      </div>
    </div>
    <header>
      <button class="back" data-testid="room-back" @click="g.board">‹ 案情板</button>
      <strong>{{ P[n] }}</strong>
      <small
        >{{ review ? '复勘' : '初勘' }} {{ spots.filter(([id]) => done(id)).length }} /
        {{ spots.length }}</small
      >
      <div class="tools">
        <button v-if="n === 3" @click="report('power')">停电调查报告</button>
        <button v-if="n === 0" @click="report('report')">现场检验报告</button>
        <button @click="g.modal = 'hint'"><BoardIcon name="lamp" />调查思路</button
        ><button @click="g.modal = 'file'"><BoardIcon name="book" />卷宗</button>
      </div>
    </header>
    <footer>
      <span class="pan-help">← 左右滑动查看现场 →</span>
      {{
        spots.some(([id]) => !done(id) && !queued(id))
          ? '寻找微光，点击调查'
          : '本轮已勘查，返回案情板继续调查'
      }}
      <button class="reveal-btn" :aria-pressed="pinned" @click="pinned = !pinned">
        {{ pinned ? '隐藏调查点' : '显示调查点' }}<kbd>Tab</kbd>
      </button>
      <span class="shortcut">Q 返回</span>
    </footer>
  </main>
</template>
<style scoped>
.scene-night {
  position: relative;
  isolation: isolate;
  height: 100dvh;
  overflow: hidden;
  background: #080c11;
  font-family: var(--song);
}
.scene-night:before {
  content: '';
  position: absolute;
  inset: -8%;
  background: var(--photo) center/cover;
  filter: blur(24px) brightness(0.35);
  z-index: -1;
}
.scene-pan {
  height: 100%;
  display: flex;
  align-items: center;
  overflow: auto;
}
.scene-photo {
  position: relative;
  flex: none;
  width: min(100vw, 177.68dvh);
  aspect-ratio: 1672/941;
  margin: auto;
}
.scene-photo img {
  display: block;
  width: 100%;
  height: 100%;
}
header {
  position: absolute;
  inset: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 2vw;
  padding: 0 2.2vw;
  height: clamp(54px, 7dvh, 90px);
  background: #090f14ee;
  border-bottom: 1px solid var(--edge);
  font-size: clamp(15px, 1.35vw, 26px);
  color: #eee2ce;
}
header strong {
  font-size: 1.45em;
  font-weight: normal;
  letter-spacing: 0.07em;
}
header small {
  color: #edb563;
  font: 0.85em system-ui;
}
header button {
  display: flex;
  align-items: center;
  gap: 0.55em;
  padding: 0;
}
header button:hover {
  color: var(--honey);
}
.back,
.tools button:first-child {
  border-right: 1px solid var(--edge);
  padding-right: 2vw;
}
.tools {
  display: flex;
  align-items: center;
  gap: 2vw;
  margin-left: auto;
}
.tools svg {
  width: 1.15em;
  height: 1.15em;
}
footer {
  position: absolute;
  inset: auto 0 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1em;
  padding: 3vh 0 2vh;
  font-size: clamp(14px, 1.2vw, 24px);
  letter-spacing: 0.12em;
  color: #e3cb9e;
  background: linear-gradient(transparent, #070a0ee8);
  pointer-events: none;
  text-shadow: 0 2px 3px #000;
}
footer:before,
footer:after {
  content: '';
  width: 5em;
  height: 1px;
  background: var(--edge);
}
.spot {
  position: absolute;
  transform: translate(-50%, -50%);
  min-width: 33px;
  min-height: 33px;
  padding: 0;
  border-radius: 50%;
  color: #ffbf53;
  background: transparent;
  cursor: zoom-in;
}
.spot:before,
.spot:after {
  content: '';
  position: absolute;
  pointer-events: none;
}
.spot:before {
  inset: 0;
  background: var(--photo) var(--origin) / var(--size) no-repeat;
  mask-image: radial-gradient(ellipse, #000 10%, transparent 72%);
  filter: brightness(1.85) saturate(1.15);
  opacity: 0;
  transition: opacity 0.3s;
}
.spot:after {
  width: 13px;
  height: 13px;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  background: radial-gradient(#fff4d3 0 6%, #ffdb8980 18%, transparent 72%);
  animation: glint 3.7s ease-in-out infinite;
  opacity: 0.6;
}
.spot:nth-child(even):after {
  animation-delay: -1.9s;
}
@keyframes glint {
  0%,
  100% {
    opacity: 0.22;
  }
  50% {
    opacity: 0.85;
  }
}
.spot:is(.done, .queued):after,
.reveal .spot:after,
.spot:is(:hover, :focus-visible):after {
  display: none;
}
.spot.near:before {
  opacity: 0.57;
}
.spot:is(:hover, :focus-visible):before {
  opacity: 1;
}
.spot.done:before {
  filter: brightness(1.35);
}
.reveal .spot span,
.spot:is(:hover, :focus-visible) span {
  opacity: 1;
}
.reveal .spot span {
  pointer-events: auto;
}
.reveal .spot.done:not(:hover, :focus-visible) span {
  opacity: 0.57;
}
.spot span {
  position: absolute;
  top: 15%;
  left: 82%;
  display: grid;
  place-items: center;
  transform: translate(-50%, -50%);
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.18s;
}
.spot i {
  display: grid;
  place-items: center;
  width: 21px;
  height: 21px;
  font: 16px system-ui;
  background: #241805ce;
  border: 1px solid currentColor;
  box-shadow:
    0 0 0 3px #16100cb3,
    0 0 15px #ffb02e88;
  transform: rotate(45deg);
}
.spot i:empty:before {
  content: '';
  width: 7px;
  height: 7px;
  background: currentColor;
}
.spot:not(.done, .queued) i {
  animation: breathe 2.5s infinite alternate;
}
@keyframes breathe {
  to {
    box-shadow:
      0 0 0 6px #efd1a02b,
      0 0 25px #ffb02eb0;
  }
}
.spot:is(.done, .queued) i {
  transform: none;
  border-radius: 50%;
  background: #101a1fcd;
  color: #b7beb8;
  box-shadow: 0 1px 7px #0009;
}
.spot.queued i {
  color: var(--honey);
}
.spot b {
  pointer-events: none;
  position: absolute;
  left: calc(100% + 13px);
  white-space: nowrap;
  background: #100e0bf2;
  color: #f8e9cd;
  font: clamp(14px, 1.2vw, 22px) var(--song);
  border: 1px solid #aa8149;
  padding: 0.45em 0.8em;
  opacity: 0;
}
.spot.reverse b {
  left: auto;
  right: calc(100% + 13px);
}
.spot:is(:hover, :focus-visible) {
  z-index: 2;
  background: radial-gradient(#f5ad4722, transparent 72%);
}
.spot:is(:hover, :focus-visible) b {
  opacity: 1;
}
.reveal-btn {
  pointer-events: auto;
  border: 1px solid #cba2618a;
  border-radius: 5px;
  padding: 0.38em 0.8em;
  background: #10151ce0;
  color: #f5d59b;
  font-size: inherit;
}
.reveal-btn:hover,
.reveal-btn[aria-pressed='true'] {
  border-color: #ffcd78;
  color: #ffcd78;
  background: #30271c;
}
kbd {
  margin-left: 0.6em;
  font: 0.85em system-ui;
  border: 1px solid currentColor;
  border-radius: 4px;
  padding: 0 0.35em;
}
@media (hover: none), (max-width: 600px) {
  kbd {
    display: none;
  }
  .spot:after {
    width: 19px;
    height: 19px;
  }
}
.pan-help {
  display: none;
}
@media (max-aspect-ratio: 1/1) {
  .scene-photo {
    width: max(100vw, min(136dvh, 880px));
  }
  header {
    flex-wrap: wrap;
    height: auto;
    padding: 12px;
    gap: 10px;
  }
  header strong {
    font-size: 18px;
  }
  .scene-pan {
    align-items: center;
  }
  .tools {
    font-size: 14px;
  }
  footer {
    flex-wrap: wrap;
    gap: 0.5em;
    padding: 8px;
    font-size: 12px;
  }
  .pan-help {
    width: 100%;
    text-align: center;
    display: block;
  }
  .shortcut {
    display: none;
  }
  footer:before,
  footer:after {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .spot:after,
  .spot:not(.done, .queued) i {
    animation: none;
  }
}
</style>
