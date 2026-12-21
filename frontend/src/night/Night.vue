<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useBoardHover } from './boardHover'
import BootScreen from '../components/game/BootScreen.vue'
import DetectiveMark from '../components/game/DetectiveMark.vue'
import { useAudio } from '../composables/useAudio'
import { art, P, useNight } from './game'
import Board from './Board.vue'
import Interview from './Interview.vue'
import Room from './Room.vue'
import Overlay from './Overlay.vue'
import Verdict from './Verdict.vue'
defineOptions({ name: 'NightGame' })
const g = useNight(),
  boot = ref(true),
  audio = useAudio()
const noticeBox = ref<HTMLElement>()
// Keep the delivery banner above inspection dialogs without moving focus.
watch(
  [noticeBox, () => g.notice],
  ([el, message]) => {
    if (el && message.startsWith('补充材料已送达') && el.showPopover) {
      el.showPopover()
    }
  },
  { flush: 'post' },
)
const interviewHover = useBoardHover('button:enabled')
watch(
  () => g.page === 'board' || g.page === 'interview',
  (active) => audio.setCaseMix(active),
  { immediate: true },
)
function unlock() {
  if (!audio.unlocked.value) void audio.unlock()
}
function key(e: KeyboardEvent) {
  unlock()
  if (
    boot.value ||
    e.key.toLowerCase() !== 'q' ||
    e.repeat ||
    e.isComposing ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    (e.target instanceof HTMLElement &&
      e.target.matches('input:not([type=range]):not([type=checkbox]),textarea,select'))
  )
    return
  if (g.modal) {
    e.stopImmediatePropagation()
    g.modal = ''
    return
  }
  if (g.busy || document.querySelector('dialog[open]')) return
  if (g.page === 'room' || g.page === 'vote') g.board()
  else if (g.page === 'board') g.open('menu')
}
onMounted(() => {
  void g.boot()
  window.addEventListener('keydown', key, true)
})
onBeforeUnmount(() => {
  audio.setCaseMix(false)
  window.removeEventListener('keydown', key, true)
})
</script>
<template>
  <div
    class="night-game"
    @pointerdown.capture="unlock"
    v-on="g.page === 'interview' ? interviewHover : {}"
  >
    <BootScreen v-if="boot" @complete="boot = false" />
    <main
      v-if="g.page === 'menu'"
      class="ng-menu"
      :style="{ '--art': 'url(' + art('cover_rainy_institute') + ')' }"
    >
      <div class="ng-mast"><DetectiveMark /><i />THE TRUING MURDERS</div>
      <h1>停电之夜</h1>
      <div class="ng-tag">澄明研究所 / 雨夜</div>
      <nav v-if="g.ready" aria-label="主菜单">
        <button v-if="g.s.started" data-testid="continue" @click="g.resume">
          继续调查<small
            >{{
              g.s.resume === 'board'
                ? '案情板'
                : g.s.resume === 'prologue'
                  ? '序章'
                  : g.s.resume === 'vote'
                    ? '指控草稿'
                    : g.s.resume === 'truth' || g.s.resume === 'result'
                      ? '结案卷宗'
                      : P[g.s.p]
            }}
            · {{ new Date(g.s.saveAt).toLocaleString('zh-CN') }}</small
          >
        </button>
        <button
          data-testid="new-game"
          :disabled="g.busy"
          @click="g.s.started ? (g.modal = 'restart') : g.start()"
        >
          开始新游戏
        </button>
        <button @click="g.modal = 'settings'">音画设置</button>
        <button
          v-if="g.history.length || g.legacyError || g.s.results.length"
          @click="g.modal = 'old'"
        >
          历史档案
        </button>
      </nav>
      <div v-else class="ng-loading" aria-live="polite">
        {{ g.error || '正在调取案卷…' }}
        <template v-if="g.error">
          <button class="ng-btn" @click="g.boot()">重新连接</button>
          <template v-if="g.recovery">
            <button v-if="g.hasBackup" class="ng-btn gold" @click="g.boot('restore')">
              恢复最近一次有效备份
            </button>
            <button class="ng-btn" @click="g.boot('restart')">备份异常存档并重新开始</button>
            <small>恢复或重新开始前，会在本浏览器单独保存原始存档。</small>
          </template>
        </template>
      </div>
      <footer>21:25</footer>
    </main>
    <main
      v-else-if="g.page === 'prologue'"
      class="ng-prologue"
      :style="{
        backgroundImage:
          'linear-gradient(90deg,#070d14f5,#060c12a3),url(' + art('night/office') + ')',
      }"
    >
      <div>
        <div class="ng-kicker">序章 / 澄明研究所</div>
        <h1>雨夜来电</h1>
        <p>21:25，资料管理员许岚报警。</p>
        <p>“我来拿明早要送审的那袋文件……陆所长倒在桌子旁边，怎么叫都不应。”</p>
        <p>
          研究所刚经历了十分钟停电。陆衡死于他杀。办公室里，电话听筒悬在桌沿，那袋文件却不见了。
        </p>
        <button class="ng-btn gold" data-testid="enter-office" @click="g.room(0)">
          进入所长办公室 →
        </button>
      </div>
    </main>
    <Room v-else-if="g.page === 'room'" />
    <Board v-else-if="g.page === 'board'" />
    <Interview v-else-if="g.page === 'interview'" :key="g.s.p" />
    <Verdict v-else />
    <Overlay v-if="g.modal" :key="g.modal" />
    <div
      ref="noticeBox"
      :popover="g.notice.startsWith('补充材料已送达') ? 'manual' : undefined"
      v-if="(g.notice && !g.modal) || !g.saving"
      role="status"
      class="ng-notice"
    >
      {{ g.notice || '浏览器存储不可用，进度仅在当前页面有效。' }}
    </div>
  </div>
</template>
<style>
.night-game {
  --song: 'Songti SC', 'STSong', 'SimSun', serif;
  --honey: #dfab60;
  --edge: #a98a594f;
  min-height: 100dvh;
  color: #e8e2d6;
  background: #0c1117;
}
.night-game * {
  box-sizing: border-box;
}
:where(.night-game) button {
  cursor: pointer;
  color: inherit;
  background: none;
  border: none;
  font: inherit;
}
.night-game button:disabled {
  opacity: 0.46;
  cursor: default;
}
.night-game button:focus-visible {
  outline: 2px solid #eeb964;
  outline-offset: 3px;
}
.ng-menu,
.ng-prologue {
  min-height: 100dvh;
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: flex-start;
  padding: 7vh 6vw 10vh;
  background:
    linear-gradient(90deg, #060c11ea 0%, #040b10a6 25%, transparent 72%),
    var(--art) center/cover;
  color: #e8d6b6;
  font-family: var(--song);
}
.ng-menu::before {
  content: '';
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(
    108deg,
    transparent 0 66px,
    #c1dbf60e 67px,
    transparent 68px 109px
  );
  mask-image: linear-gradient(#0008, transparent 85%);
  pointer-events: none;
}
.ng-mast,
.ng-menu footer {
  display: flex;
  align-items: center;
  gap: 1em;
  font:
    clamp(10px, 0.92vw, 18px) Georgia,
    serif;
  letter-spacing: 0.34em;
}
.ng-mast i,
.ng-menu footer:before {
  content: '';
  width: 3em;
  height: 1px;
  background: #b2884b;
}
.ng-menu .detective-mark {
  width: 4.6em;
  height: 4.7em;
  opacity: 0.9;
}
.ng-menu h1 {
  font-size: clamp(54px, 7.4vw, 150px);
  letter-spacing: 0.055em;
  line-height: 1.24;
  margin: 0 0 0 -0.07em;
  text-shadow: 1px 4px 10px #000;
}
.ng-tag {
  font-size: clamp(15px, 1.3vw, 27px);
  letter-spacing: 0.28em;
  margin-top: 0.65em;
}
.ng-menu nav,
.ng-loading {
  margin-top: 8vh;
  display: grid;
  gap: 1.1vh;
}
.ng-loading {
  max-width: min(26em, 85vw);
  line-height: 1.6;
}
.ng-menu nav button {
  font-size: clamp(20px, 2vw, 36px);
  letter-spacing: 0.13em;
  text-align: left;
  padding: 0.32em 1.1em;
  position: relative;
  min-width: 13em;
  color: #d6c5aa;
  text-shadow: 1px 1px 5px #000;
}
.ng-menu nav:is(:not(:has(button:is(:hover, :focus-visible)))) button:first-child,
.ng-menu nav button:is(:hover, :focus-visible) {
  color: #f1b052;
}
.ng-menu nav button:before,
.ng-menu nav button:after {
  content: '';
  position: absolute;
  opacity: 0;
}
.ng-menu nav button:before {
  left: 0;
  top: 0.9em;
  border: 0.31em solid transparent;
  border-left-color: currentColor;
}
.ng-menu nav button:after {
  left: 1.1em;
  top: 1.9em;
  width: 100%;
  height: 1px;
  background: linear-gradient(90deg, #c08539, transparent);
}
.ng-menu nav:not(:has(button:is(:hover, :focus-visible))) button:first-child::before,
.ng-menu nav:not(:has(button:is(:hover, :focus-visible))) button:first-child::after,
.ng-menu nav button:is(:hover, :focus-visible)::before,
.ng-menu nav button:is(:hover, :focus-visible)::after {
  opacity: 1;
}
.ng-menu small {
  display: block;
  color: #c5b9a5;
  font: clamp(12px, 1vw, 18px) system-ui;
  letter-spacing: 0.05em;
  margin-top: 0.5em;
}
.ng-menu footer {
  position: absolute;
  bottom: 5%;
  right: 4%;
  letter-spacing: 0.08em;
  font-size: 17px;
}
.ng-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 9px 18px;
  border: 1px solid var(--edge);
  border-radius: 4px;
  background: #181f26;
  color: #e8d6b6;
  font-size: 15px;
  gap: 0.45em;
}
.ng-btn:hover:not(:disabled),
.ng-btn.active {
  color: #ffcb79;
  border-color: #c29355;
  background: #392d20;
}
.ng-btn.gold {
  background: #dba557;
  color: #171209;
  font-weight: bold;
}
.ng-kicker {
  letter-spacing: 0.18em;
  color: var(--honey);
  font-size: 14px;
}
.ng-prologue {
  background-size: cover;
  background-position: center;
  padding-left: 11vw;
}
.ng-prologue > div {
  max-width: 26em;
  font-size: clamp(18px, 1.6vw, 26px);
  line-height: 2;
  color: #e9e1d0;
}
.ng-prologue h1 {
  margin: 0.3em 0;
  font-size: 2.6em;
  letter-spacing: 0.14em;
}
.ng-prologue .ng-btn {
  margin-top: 1em;
  font: inherit;
  font-size: 18px;
}
.ng-notice {
  inset: auto;
  margin: 0;
  position: fixed;
  bottom: 6%;
  left: 50%;
  transform: translateX(-50%);
  background: #111a21f7;
  border: 1px solid #ab874f;
  color: #ffcf8d;
  padding: 12px 22px;
  z-index: 4000;
  pointer-events: none;
  width: max-content;
  max-width: 90%;
  box-shadow: 0 5px 30px #0009;
}
@media (max-width: 650px) {
  .ng-menu {
    background-position:
      0,
      66% center;
    background-image: linear-gradient(90deg, #050b12e0, transparent), var(--art);
  }
  .ng-mast {
    letter-spacing: 0.22em;
  }
}
</style>
