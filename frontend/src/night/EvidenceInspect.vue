<script setup lang="ts">
import { useFieldSound } from './fieldAudio'
import ArchiveStamp from './ArchiveStamp.vue'
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import ReviewLabel from './ReviewLabel.vue'
import { isReview, useNight, art, by, C, P } from './game'
import CameraReview from './CameraReview.vue'
import CaseText from './CaseText.vue'
import { useInspection } from './useInspection'
const { id } = defineProps<{ id: string }>()
const emit = defineEmits(['close'])
const sound = useFieldSound()
const g = useNight()
const { ready, failed, mark, complete, reset, circle, hint } = useInspection(id)
const box = ref<HTMLDialogElement>()
const frame = id === 'frame',
  power = id === 'power',
  after = id === 'after',
  film = after || id === 'video'
const index = frame ? 1 : power ? 10 : by(id).c
const summary = computed(() => (frame || power ? g.cards[index][0] : by(id).note))
const lines = computed(() => {
  if (frame || power) return g.cards[index].slice(1)
  return (by(id).preview ?? g.textOf(id)).split('\n')
})
const flip = ref(false),
  playing = ref(false),
  elapsed = ref(0)
// Only dialogue is available during playback. The server supplies notes after collection.
const cues = [
  [0, '林澄：“我们这边也停了。”'],
  [1.3, '林澄：“刚才那批数据还没跑完。”'],
  [2.9, '林澄：“其他楼层呢？”'],
  [3.9, '周启：“我这就去看。”'],
] as const
const caption = computed(() => [...cues].reverse().find(([start]) => elapsed.value >= start)?.[1])
const headings: Record<number, string> = {
  6: '月结用量',
  7: '买方签收联',

  10: '供电情况',
  11: '走访记录',
  13: '外楼回访',
}
const fields = computed(() => {
  switch (index) {
    case 6:
      return id === 'diff'
        ? [g.batch + ' / 同期对照', '实验组实耗 60 盒', '登记用量 100 盒', '修订签名 许岚']
        : ['批次 ' + g.batch, '入库 100 盒', '登记用量 100 盒', '结余 0 盒']
    case 7:
      return ['批次 ' + g.batch, '签收数量 40 盒', '抄送 实验组']
    case 10:
      return ['停电 21:08', '恢复 21:18', power ? '初查记录' : by(id).note]
    case 11:
      return [by(id).name, by(id).note]
    default:
      return ['外楼值班台', '接通 21:11', '结束 约 21:12', '回访记录见笔录']
  }
})
const duration = 5
let timer: number | undefined
const clock = (v: number) => '00:' + String(Math.floor(v)).padStart(2, '0')
function pause() {
  window.clearInterval(timer)
  playing.value = false
}
onBeforeUnmount(pause)
onMounted(() => {
  box.value?.showModal()
  if (!film && id !== 'call') sound(frame ? 'wood' : [8, 9, 12].includes(index) ? 'key' : 'paper')
})
function close() {
  if (!g.busy) emit('close')
}
function toggle() {
  sound('key')
  if (playing.value) {
    pause()
    return
  }
  if (elapsed.value >= duration) elapsed.value = 0
  reset()
  playing.value = true
  const offset = performance.now() - elapsed.value * 1000
  timer = window.setInterval(() => {
    elapsed.value = Math.min(duration, (performance.now() - offset) / 1000)
    if (elapsed.value >= duration) {
      pause()
      void complete()
    }
  }, 50)
}
function moveCover() {
  sound(frame ? 'wood' : 'paper')
  flip.value = !flip.value
  if (flip.value) void complete()
}
function checkChat(e: Event) {
  if (index !== 12) return
  const el = e.currentTarget as HTMLElement
  if (el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop < 3) void complete()
}
const guidance = computed(() => {
  if (film) return '点击不同时段画面查看监控录像。'
  if (id === 'frame') return '点击相框，翻到背面看看有没有留言。'
  if (id === 'packet') return '点击研究方案，移开它，查看下面的日程本。'
  if (id === 'chat') return '向下滚动手机里的聊天记录，读到最后一条。'
  if (id === 'call')
    return playing.value
      ? '留意两人的对话，字幕结束后将显示笔录。'
      : elapsed.value
        ? '点击播放键，继续查看字幕。'
        : '点击录音机上的播放键，查看通话字幕。'
  return hint.value
})
</script>
<template>
  <dialog
    ref="box"
    :aria-label="C[index]"
    @click.self="close"
    @cancel.prevent="close"
    @keydown.q.prevent="close"
  >
    <div class="station">
      <div
        class="photo"
        :style="{
          backgroundImage:
            [1, 8, 9, 12].includes(index) || film
              ? undefined
              : 'url(' +
                art('night/' + (id === 'call' ? 'tape' : index === 6 ? 'ledger' : 'report')) +
                ')',
        }"
      >
        <button v-if="frame" class="print" :class="{ reverse: flip }" @click="moveCover">
          <img :src="art('night/friends')" alt="陆衡与沈砚的旧合照" />
          <span
            >第一张桌子，第一间实验室。<br /><br />等以后有了自己的研究所，咱们还坐一块儿。<br /><br />——
            陆衡</span
          >
        </button>
        <template v-else-if="id === 'packet'">
          <div class="page">
            <small>所长办公室 / 日程</small>
            <h3>明早送审</h3>
            {{ g.batch }} 耗材用量差异
            <hr />
            今晚取件 · 已通知许岚
          </div>
          <button class="cover" :class="{ moved: flip }" @click="moveCover">
            <em>研究方案</em><small>沈砚</small><br /><br />{{ flip ? '放回' : '移开方案 ↑' }}
          </button>
        </template>
        <CameraReview v-else-if="film" :after="after" @complete="complete" />
        <template v-else-if="id === 'call'">
          <button aria-label="播放或暂停录音" class="play" @click="toggle"></button>
          <div class="tape">
            <div class="wave">
              <i
                v-for="i in 48"
                :key="i"
                :style="{
                  height: 20 + Math.abs(Math.sin(i * 17)) * 78 + '%',
                  background: i <= (elapsed / duration) * 48 ? '#ffca72' : '#776455',
                }"
              ></i>
            </div>
            <button @click="toggle">
              {{ playing ? 'Ⅱ 暂停' : elapsed >= duration ? '↺ 重播' : '▶ 播放' }}
              {{ clock(elapsed) }} / {{ clock(duration) }}
            </button>
            <p aria-live="polite">
              {{ playing || elapsed ? caption : '21:09 应急电话 · 字幕回放' }}
            </p>
          </div></template
        >
        <div v-else-if="index === 8" class="pc">
          <div class="bar">▣ 澄明研究所 / 财务查询</div>
          <section>
            <small>交易查询 / 往来明细</small>
            <h3>账户流水</h3>
            <p>户名 沈砚 · 共 2 笔</p>
            <table>
              <thead>
                <tr>
                  <th>顺序</th>
                  <th>方向</th>
                  <th>对方</th>
                  <th>备注</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>首笔</td>
                  <td>转入</td>
                  <td>买方</td>
                  <td>{{ g.batch }} 耗材货款</td>
                </tr>
                <tr>
                  <td>次日</td>
                  <td>转出</td>
                  <td>许岚</td>
                  <td>—</td>
                </tr>
              </tbody>
            </table>
            <small>只读查询 / 1 页</small>
          </section>
        </div>
        <div v-else-if="index === 9 || index === 12" class="device">
          <div class="status">
            <time>{{ new Date().toTimeString().slice(0, 5) }}</time
            ><i></i><span>▂▄▆█ 5G ▰</span>
          </div>
          <div class="scroll" tabindex="0" @scroll="checkChat">
            <h3>{{ index === 9 ? '收件箱 / 陆衡' : '沈砚与陆衡' }}</h3>
            <template v-if="index === 9"
              ><small>致 林澄 · 案发前三天</small>
              <p>{{ lines[1] }}</p></template
            >
            <template v-else
              ><small>{{ lines[0] }}</small>
              <p>今天上午</p>
              <p
                v-for="(msg, i) in lines.slice(2)"
                :key="msg"
                class="bubble"
                :class="{ out: i === 1 }"
              >
                {{ i === 0 ? '陆衡 ' : '' }}{{ msg }}
              </p>
              <button v-if="!ready" class="read-end" @click="complete">已读到末尾</button></template
            >
          </div>
        </div>
        <div v-else :key="mark" class="page" tabindex="0">
          <small>澄明研究所 / {{ headings[index] }}</small>
          <h3>{{ C[index] }}</h3>
          <p v-for="(field, i) in fields" :key="i">
            <span
              >{{ field }}
              <svg
                v-if="index === 6 && (i === 1 || i === 2)"
                viewBox="0 0 220 52"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  pathLength="1"
                  :style="{ animationDelay: i * 0.55 - 0.25 + 's' }"
                  d="M185 7C100 -3 4 5 4 28S218 59 216 22Q212 4 139 6"
                />
              </svg>
            </span>
          </p>
        </div>
      </div>
      <div class="notes">
        <header>
          {{ P[g.s.room] }} / 现场勘查<button aria-label="关闭" @click="close">×</button>
        </header>
        <div v-if="!ready" class="inspect-guide" aria-live="polite">
          <small>现场观察</small>
          <h2>{{ C[index] }}</h2>
          <strong>{{ guidance }}</strong>
        </div>
        <div v-else class="sheet">
          <ArchiveStamp :exhibit="id" />
          <small>澄明研究所 / {{ film ? '监控室' : id === 'call' ? '值班台' : '调查笔录' }}</small>
          <h2>{{ C[index] }}</h2>

          <ReviewLabel v-if="isReview(id)" :id="id" />
          <p><CaseText :text="summary" /></p>
          <details v-if="lines.length" open>
            <summary>{{ power || frame ? '补充记录' : by(id).name }}</summary>
            <p v-for="(line, i) in lines" :key="i">
              <ReviewLabel v-if="power" :id="g.reviewFor(index, line)" /><CaseText :text="line" />
            </p>
          </details>
        </div>
        <button v-if="ready" class="ng-btn gold" @click="g.boardCard(index)">
          已录入卷宗，点击查看
        </button>
        <button v-else-if="failed && !g.busy" @click="complete">{{ g.notice }} · 重试</button>
        <footer>
          <button @click="close">收起 Q</button>
          <button v-if="frame" @click="moveCover">{{ flip ? '查看正面' : '翻看背面' }}</button>
          <button v-else-if="index === 6" @click="circle">重新圈注</button>
        </footer>
      </div>
    </div>
  </dialog>
</template>
<style scoped src="./inspection.css"></style>
<style scoped>
.photo {
  overflow: hidden;
  container-type: inline-size;
  isolation: isolate;
  min-width: 0;
}
.notes h2 {
  margin: 0.45em 0;
}
.notes p {
  line-height: 1.85;
  margin: 0.55em 0;
}
.page,
.cover,
.print,
.device,
.tape {
  position: absolute;
  font: 4cqw/1.7 var(--song);
}
.page {
  inset: 18% 18% 10% 14%;
  color: #362719;
  overflow: auto;
  scrollbar-width: thin;
}
.photo h3 {
  font: bold 1.4em/2 var(--song);
  border-bottom: 3px double;
  margin: 0.45em 0;
}
.page p {
  border-bottom: 1px solid #53382266;
  padding: 0.55em 0;
}
.page p:has(svg) {
  padding-inline-start: 12%;
}
.page span {
  position: relative;
}
svg {
  position: absolute;
  width: 120%;
  height: 185%;
  left: -10%;
  top: -40%;
  fill: none;
  stroke: #b32b1a;
  stroke-width: 3;
}
path {
  stroke-dasharray: 1;
  animation: ink 0.48s ease-out backwards;
}
@keyframes ink {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}
.cover,
.print {
  inset: 12% 11%;
  width: 78%;
  height: 76%;
  transform: rotate(-4deg);
  transition: transform 0.55s;
  transform-style: preserve-3d;
}
.print img,
.print span,
.cover {
  box-shadow: 0 6px 22px #21150899;
  background: #eee0c7;
  color: #362719;
}
.print img,
.print span {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 4%;
  backface-visibility: hidden;
}
.print span {
  transform: rotateY(180deg);
  padding: 28% 10%;
  text-align: left;
  font:
    5cqw/1.6 KaiTi,
    serif;
}
.reverse {
  transform: rotateY(180deg) rotate(-3deg);
}
.cover {
  font-size: 6cqw;
  background: linear-gradient(100deg, #997957, #e5cba3 6%, #cdaa77);
  border: 1px solid #977443;
}
.cover.moved {
  transform: translateY(76%) rotate(7deg);
}
.device {
  background: #141d23;
  color: #ede9dd;
  border: 2cqw solid #242426;
  box-shadow: 0 6px 24px #000a;
  inset: 7% 15%;
  border-radius: 6cqw;
  padding: 6%;
  overflow: auto;
  scrollbar-width: thin;
}
.bubble {
  background: #374451;
  padding: 6%;
  border-radius: 2cqw;
  margin: 4% 8% 4% 0;
}
.bubble.out {
  background: #415952;
  margin: 4% 0 4% 8%;
}
.play {
  position: absolute;
  left: 52%;
  top: 46%;
  width: 9%;
  height: 6%;
  border: 2px solid #ffcf7b;
  box-shadow: 0 0 14px #efba58;
}
.tape {
  inset: 65% 6% 0;
  text-align: center;
  color: #f6e6cc;
}
.wave {
  display: flex;
  align-items: center;
  gap: 1%;
  height: 7cqw;
  margin-bottom: 4%;
}
.wave i {
  flex: 1;
}
@media (prefers-reduced-motion: reduce) {
  path {
    animation: none;
  }
  .print,
  .cover {
    transition: none;
  }
}

.photo {
  background-image: radial-gradient(ellipse at 45% 36%, #48525c, #151c23 62%, #080c11);
}
.print {
  inset: 9% 7%;
  width: 86%;
  height: 82%;
  transform: rotate(-2deg);
}
.print.reverse {
  transform: rotateY(180deg) rotate(-2deg);
}
.print img,
.print span {
  border: 4cqw ridge #744428;
  background: #e6d4ae;
  outline: 1px solid #a87945;
  box-shadow:
    0 4cqw 7cqw #000b,
    inset 0 0 0 0.55cqw #a67746,
    inset 0 0 3cqw #432510;
}
.print img {
  object-fit: cover;
}
.cover em,
.cover small {
  display: block;
  font:
    10cqw/1.6 STXingkai,
    '华文行楷',
    KaiTi,
    cursive;
  transform: rotate(-5deg);
  color: #152c45;
}
.cover small {
  font-size: 6cqw;
  margin-left: 35%;
}
.cover {
  font-size: 4cqw;
}
.device {
  display: flex;
  flex-direction: column;
  inset: 4% 13%;
  overflow: hidden;
  padding: 0;
  border: 1.7cqw solid #06090b;
  box-shadow:
    0 0 0 0.4cqw #80888b,
    0 4cqw 8cqw #0009;
  border-radius: 9cqw;
  font: 3.45cqw/1.65 sans-serif;
}
.device:after {
  content: '';
  width: 30%;
  height: 0.8cqw;
  background: #eee;
  border-radius: 1cqw;
  margin: 2cqw auto;
}
.status {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 2cqw 5cqw;
  font: bold 2.5cqw sans-serif;
}
.status i {
  position: absolute;
  left: 37%;
  width: 26%;
  height: 4cqw;
  border-radius: 4cqw;
  background: black;
}
.scroll {
  overflow: auto;
  scrollbar-width: none;
  padding: 0 4cqw;
}
.device h3 {
  text-align: center;
  border-bottom: 1px solid #52616c;
  font: bold 4cqw/2 sans-serif;
}
.pc {
  position: absolute;
  inset: 14% 3% 20%;
  background: #eff3f6;
  border: 2cqw solid #101517;
  box-shadow:
    0 0 0 0.3cqw #57616b,
    0 4cqw 6cqw #0008;
  color: #263945;
  font: 3.25cqw/1.7 sans-serif;
  border-radius: 1cqw;
}
.pc:after {
  content: '';
  position: absolute;
  top: 103%;
  left: 30%;
  width: 40%;
  height: 13%;
  background: linear-gradient(#141617, #535960);
  clip-path: polygon(30% 0, 70% 0, 75% 80%, 100% 90%, 100% 100%, 0 100%, 0 90%, 25% 80%);
}
.bar {
  background: #244660;
  color: white;
  padding: 3%;
}
.pc section {
  padding: 5%;
}
table {
  width: 100%;
  border-collapse: collapse;
  background: white;
  margin: 5% 0;
  text-align: left;
}
th,
td {
  padding: 3% 2%;
  border-bottom: 1px solid #ccd5da;
}
th {
  background: #dbe5ed;
}
.read-end {
  width: 100%;
  padding: 8px;
  color: #e8c48b;
}
</style>
