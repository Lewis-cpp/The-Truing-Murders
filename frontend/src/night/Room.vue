<script setup lang="ts">
import { computed } from 'vue'
import { useNight, art, P, roomNames } from './game'
import BoardIcon from './BoardIcon.vue'
defineOptions({ name: 'NightRoom' })
const g = useNight()
// Coordinates stay relative to the uncropped painting, including in portrait mode.
type Spot = [string, string, number, number, number, number]
const rooms: Spot[][] = [
  [
    ['phone', '查看听筒', 34, 76, 8, 22],
    ['packet', '翻开日程本', 48, 51, 19, 11],
    ['frame', '端详旧合照', 79, 43, 11, 19],
    ['assistant', '查看便笺，回访助理', 61, 54, 8, 8],
    ['echo', '回拨外楼值班台', 20, 52, 12, 13],
    ['reply', '翻查信函', 15, 43, 11, 7],
    ['chat', '查看手机', 68, 50, 6, 9],
  ],
  [
    ['video', '调阅出入画面', 82, 44, 10, 12],
    ['after', '调阅复电画面', 91, 57, 10, 12],
    ['job', '核查夜班表', 70, 28, 11, 25],
    ['first', '查阅交班簿', 22, 78, 32, 17],
    ['call', '听报障录音', 50, 73, 9, 17],
  ],
  [
    ['books', '翻阅实验记录', 30, 78, 32, 16],
    ['sum', '查看耗材登记表', 74, 80, 30, 16],
    ['diff', '对照两份用量', 55, 84, 7, 10],
    ['checksale', '核对收货单', 52, 61, 15, 9],
    ['money', '查询收款记录', 78, 48, 13, 16],
  ],
  [
    ['guard', '联系保安', 15, 74, 9, 18],
    ['attendance', '核对请假和巡检', 90, 33, 10, 25],
    ['expert', '申请设备复核', 61, 34, 20, 26],
    ['visit', '查看白班记录', 50, 81, 32, 16],
    ['verify', '致电值班组核实', 89, 77, 15, 15],
  ],
]
const n = g.s.room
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
  if (id === 'frame') {
    if (!done(id)) g.s.opened.push(1)
    g.s.idx = 1
    g.modal = 'file'
    return
  }
  if (g.can(id) && !(await g.act(id))) return
  if (queued(id)) {
    g.toast('已联系对方，回复将补入卷宗。先去核对其他地方的线索。')
    return
  }
  g.read(id)
}
</script>
<template>
  <main class="scene-night" :style="{ '--photo': 'url(' + src + ')' }">
    <div class="scene-pan">
      <div class="scene-photo">
        <img :src="src" :alt="P[n]" draggable="false" />
        <button
          v-for="[id, label, x, y, w, h] in spots"
          :key="id"
          :disabled="g.busy"
          :data-testid="'spot-' + id"
          :aria-label="label"
          :style="{ left: x + '%', top: y + '%', width: w + '%', height: h + '%' }"
          class="spot"
          :class="{ done: done(id), queued: queued(id), reverse: x > 64 }"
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
        <button @click="g.modal = 'hint'"><BoardIcon name="lamp" />调查思路</button
        ><button @click="g.modal = 'file'"><BoardIcon name="book" />卷宗</button>
      </div>
    </header>
    <footer>
      <span class="pan-help">← 左右滑动查看现场 →</span>
      {{
        spots.some(([id]) => !done(id) && !queued(id))
          ? '点击金色标记调查'
          : '本轮已勘查，返回案情板继续调查'
      }}
      <span class="shortcut">· Q 返回</span>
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
  background: radial-gradient(#f9a64015, transparent 70%);
  cursor: zoom-in;
}
.spot span {
  position: absolute;
  top: 15%;
  left: 82%;
  display: grid;
  place-items: center;
  transform: translate(-50%, -50%);
  pointer-events: auto;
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
  background: radial-gradient(#f5ad4740, transparent 72%);
}
.spot:is(:hover, :focus-visible) b {
  opacity: 1;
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
    flex-direction: column;
    font-size: 12px;
  }
  .pan-help {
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
  .spot:not(.done, .queued) i {
    animation: none;
  }
}
</style>
