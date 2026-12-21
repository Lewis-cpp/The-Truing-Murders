<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import ReviewLabel from './ReviewLabel.vue'
import { isReview, P, C, SAY, BIO, roles, by, portrait, useNight, art } from './game'
import { boardTracks, useAudio } from '../composables/useAudio'
import { nextHint } from './hints'
import CaseText from './CaseText.vue'
defineOptions({ name: 'NightOverlay' })
const g = useNight(),
  a = useAudio()
function readTimeline(id: string) {
  a.playSfx('page')
  g.read(id)
}
const titles = {
  settings: '音画设置',
  hint: '调查思路',
  log: '调查日志',
  people: '人物档案',
  file: '证据卷宗',
  timeline: '时间线',
  testimony: '证词记录',
  detail: '调查记录',
  restart: '重新开局',
  old: '历史档案',
  prologue: '雨夜来电',
  confirm: '提交指控',
  voteIntro: '准备好定案了吗？',
  '': '',
}
const box = ref<HTMLDialogElement>(),
  degree = ref(1)
const hints = computed(() => nextHint(g))
const notes = computed(() => g.s.log.map(by))
const persons = [7, 6, 5, 4, 8]
const names = [...P, '陆衡']
function close() {
  g.modal = ''
}
onMounted(() => box.value?.showModal())
onBeforeUnmount(() => box.value?.close())
</script>
<template>
  <dialog
    ref="box"
    :class="{ wide: ['file', 'people', 'testimony', 'old'].includes(g.modal) }"
    aria-labelledby="ng-title"
    @click.self="close"
    @cancel.prevent="close"
  >
    <div class="inner">
      <header>
        <h2 id="ng-title">{{ titles[g.modal] }}</h2>
        <button class="dismiss" aria-label="关闭" data-testid="close-modal" @click="close">
          ×
        </button>
      </header>
      <section>
        <template v-if="g.modal === 'settings'">
          <label
            >主音量
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              :value="a.volume.value"
              @input="a.setVolume(Number(($event.target as HTMLInputElement).value))"
            />
            {{ Math.round(a.volume.value * 100) }}%</label
          >
          <label
            >静音
            <input type="checkbox" :checked="a.muted.value" @change="a.setMuted(!a.muted.value)"
          /></label>
          <label
            >背景音乐（案情板与审讯）
            <select
              :value="a.music.value"
              @change="a.setMusic(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="(title, id) in boardTracks" :key="id" :value="id">{{ title }}</option>
            </select>
          </label>
          <label
            >环境音（雨雷与房间声）
            <input
              type="checkbox"
              :checked="a.ambientEnabled.value"
              @change="a.setAmbientEnabled(!a.ambientEnabled.value)"
          /></label>
          <p>
            移动鼠标寻找微光，点击物品调查。按 Tab 或点击下方按钮切换调查点显示。按 Q
            返回上一层。审讯时可在对话框内滚动回看。
          </p>
          <small>调查进度自动保存在当前浏览器。旧版存档独立保留。</small>
        </template>
        <template v-else-if="g.modal === 'prologue'">
          <h3>21:25 澄明研究所</h3>
          <p>“我来拿明早要送审的那袋文件……陆所长倒在桌子旁边，怎么叫都不应。”</p>
          <p>许岚的报警电话打来时，供电刚刚恢复七分钟。现场的听筒悬在桌沿。那袋文件却不见了。</p>
          <p v-for="n in [0, 2, 10]" :key="n"><CaseText :text="g.cards[n][0]" /></p>
        </template>
        <template v-else-if="g.modal === 'hint'">
          <article v-for="(hint, i) in hints.slice(0, degree)" :key="hint">
            <small>{{ ['想一想', '去哪里查', '具体怎么做'][i] }}</small>
            <p>{{ hint }}</p>
          </article>
          <button v-if="degree < 3" class="ng-btn" @click="degree++">
            {{ degree === 1 ? '再提示一点' : '告诉我具体操作' }}
          </button>
          <button v-else class="ng-btn gold" @click="close">继续调查</button>
        </template>
        <template v-else-if="g.modal === 'detail'">
          <small>{{ P[by(g.reading).p] }} / {{ by(g.reading).name }}</small>
          <h3>{{ C[by(g.reading).c] }}</h3>
          <ReviewLabel v-if="isReview(g.reading)" :id="g.reading" :key="g.reading" />
          <p class="transcript"><CaseText :text="g.textOf(g.reading)" /></p>
          <button
            class="link"
            @click="
              () => {
                g.s.idx = by(g.reading).c
                g.modal = 'file'
              }
            "
          >
            已记入卷宗 ›
          </button>
          <button v-for="id in g.bonus" :key="id" class="row" @click="g.read(id)">
            收到补充材料 · {{ by(id).name }} ›
          </button>
        </template>
        <div v-else-if="g.modal === 'file'" class="split">
          <aside>
            <button
              v-for="i in g.ids"
              :key="i"
              class="row"
              :class="{ selected: i === g.s.idx }"
              @click="g.s.idx = i"
            >
              {{ C[i] }} <small v-if="g.unreadReview(i)" class="updated">有更新</small>
            </button>
          </aside>
          <div>
            <h3>{{ C[g.s.idx] }}</h3>
            <img
              v-if="g.s.idx === 13"
              class="phone-print"
              :src="art('night/phone')"
              alt="所长办公室内线电话现场特写"
            />
            <p v-for="(line, i) in g.cards[g.s.idx]" :key="g.s.idx + '-' + i">
              <ReviewLabel :id="g.reviewFor(g.s.idx, line)" />
              <CaseText :text="line" />
            </p>
            <small v-if="notes.some((n) => n.c === g.s.idx)">原始记录</small>
            <button
              v-for="n in notes.filter((n) => n.c === g.s.idx)"
              :key="n.id"
              class="row"
              @click="g.read(n.id)"
            >
              {{ P[n.p] }} · {{ n.name }} ›
            </button>
          </div>
        </div>
        <template v-else-if="g.modal === 'timeline'">
          <div v-for="event in g.timeline" :key="event.text" class="stamp">
            <small>{{ event.time }}</small
            ><button v-if="event.id" @click="readTimeline(event.id)">
              <CaseText :text="event.text" /> ›</button
            ><CaseText v-else :text="event.text" />
          </div>
        </template>
        <template v-else-if="g.modal === 'log'">
          <small v-if="!notes.length">暂无调查记录。先去办公室看看。</small>
          <button v-for="n in [...notes].reverse()" :key="n.id" class="row" @click="g.read(n.id)">
            <small>{{ P[n.p] }}</small> {{ n.name }}
            <small v-if="g.s.unreadReviews.includes(n.id)" class="updated">有更新</small> ›
          </button>
        </template>
        <div v-else-if="g.modal === 'people' || g.modal === 'testimony'" class="split">
          <aside>
            <button
              v-for="i in persons"
              :key="i"
              class="row"
              :class="{ selected: g.person === i }"
              @click="g.person = i"
            >
              {{ names[i] }}</button
            ><button class="row" :class="{ selected: g.person === 9 }" @click="g.person = 9">
              其他证人
            </button>
          </aside>
          <div v-if="g.person === 9">
            <h3>其他证人</h3>
            <p v-if="!notes.some((n) => n.w)">走访后，这里会记下每位证人的身份和说法。</p>
            <button
              v-for="n in notes.filter((n) => n.w || n.id === 'echo')"
              :key="n.id"
              class="row"
              @click="g.read(n.id)"
            >
              {{ n.w || '外楼值班员 · 补充笔录' }}
              <p><CaseText :text="n.note" /></p>
            </button>
          </div>
          <div v-else>
            <img
              v-if="g.person < 8"
              class="portrait"
              :src="portrait(g.person, g.mood(g.person))"
              alt=""
            />
            <h3>
              {{ names[g.person] }} <small>{{ roles[g.person - 4] }}</small>
            </h3>
            <p><CaseText :text="BIO[g.person - 4]" /></p>
            <template v-if="g.person < 8">
              <small
                >初询笔录
                {{
                  (g.person === 5 && g.has('blame')) || (g.person === 6 && g.has('break'))
                    ? ' · 已改口'
                    : ''
                }}</small
              >
              <p><CaseText :text="SAY[g.person - 4]" /></p>
              <button
                v-for="n in notes.filter((n) => n.p === g.person)"
                :key="n.id"
                class="row"
                @click="g.read(n.id)"
              >
                <CaseText :text="n.v || n.note || n.name" /> ›
              </button>
              <button v-if="g.page === 'board'" class="ng-btn gold" @click="g.interview(g.person)">
                开始审讯
              </button>
            </template>
            <template v-else
              ><p v-for="n in [0, 2]" :key="n"><CaseText :text="g.cards[n][0]" /></p
            ></template>
          </div>
        </div>
        <template v-else-if="g.modal === 'restart'">
          <p>开始新游戏会替换《停电之夜》的当前进度。结案次数和旧版存档都会保留。</p>
          <button class="ng-btn" @click="close">取消</button>
          <button class="ng-btn gold" :disabled="g.busy" @click="g.start">确认重新开始</button>
        </template>
        <template v-else-if="g.modal === 'old'">
          <h3>本机结案记录</h3>
          <p v-if="!g.s.results.length">暂无记录</p>
          <p v-for="r in g.s.results" :key="r.date">
            {{ new Date(r.date).toLocaleString() }}
            {{ ['错误指控', '证据不足', '案件告破', '真相大白', '完美推理'][r.tier] }}
          </p>
          <h3>旧版存档 <small>只读</small></h3>
          <p v-if="g.legacyError">旧档暂时无法载入。</p>
          <button
            v-for="r in g.history"
            :key="r.session_id"
            class="row"
            @click="g.oldRecord(r.session_id)"
          >
            {{ r.title }} · {{ new Date(r.saved_at).toLocaleString() }}
            {{ g.records?.records.find((item) => item.session_id === r.session_id)?.rating }} ›
          </button>
          <div v-if="g.legacy">
            <h4>
              {{ g.legacy.session.title }} ·
              {{ new Date(g.legacy.session.saved_at).toLocaleString() }}
            </h4>
            <p>{{ g.legacy.intro_text }}</p>
            <article v-for="(item, i) in g.legacy.known_information" :key="i">
              {{ item.content }}
            </article>
            <article v-for="e in g.legacy.evidence" :key="e.evidence_id">
              <small>{{ e.name }}</small>
              <p>{{ e.content }}</p>
            </article>
          </div>
          <p v-else-if="!g.legacyError && !g.history.length">当前浏览器没有旧版存档。</p>
        </template>
        <template v-else-if="g.modal === 'voteIntro'">
          <p>指控书里的备选说法可能会提前透露调查方向。可以先写草稿，再回现场补查。</p>
          <button class="ng-btn" @click="close">继续调查</button>
          <button
            class="ng-btn gold"
            @click="
              () => {
                g.s.seenVote = true
                g.open('vote')
              }
            "
          >
            查看指控书
          </button>
        </template>
        <template v-else-if="g.modal === 'confirm'">
          <p>提交后将根据选择和已经查实的材料评定结果。你可以回到现场继续调查，再次提交。</p>
          <button class="ng-btn" @click="close">再想想</button>
          <button
            class="ng-btn gold"
            data-testid="confirm-verdict"
            :disabled="g.busy"
            @click="
              () => {
                close()
                g.submit()
              }
            "
          >
            确认指控
          </button>
        </template>
        <p v-if="g.notice && g.modal !== 'detail'" role="status">{{ g.notice }}</p>
      </section>
      <footer><button class="ng-btn" @click="close">收起 Q</button></footer>
    </div>
  </dialog>
</template>
<style scoped>
.updated {
  color: #ffcf80;
  font-weight: bold;
}
.phone-print {
  display: block;
  width: min(100%, 360px);
  margin: 14px auto 18px;
  border: 7px solid #e6dbc3;
  box-shadow: 0 5px 16px #0008;
}
dialog {
  padding: 0;
  border: 1px solid #9e7c4599;
  width: min(92vw, 640px);
  background: #111820;
  color: #e2ded4;
  border-radius: 7px;
  box-shadow: 0 22px 100px #000b;
  max-height: 90dvh;
  overflow: hidden;
}
dialog.wide {
  width: min(94vw, 870px);
}
dialog::backdrop {
  background: #030710a6;
  backdrop-filter: blur(5px);
}
.inner {
  display: flex;
  flex-direction: column;
  max-height: 89dvh;
}
header,
footer,
label,
.stamp {
  display: flex;
  align-items: center;
  gap: 1em;
}
header,
footer {
  padding: 14px 24px;
  justify-content: space-between;
  border-bottom: 1px solid var(--edge);
}
footer {
  justify-content: flex-end;
  border: 0;
  border-top: 1px solid var(--edge);
}
h2,
h3 {
  font: 600 24px var(--song);
  margin: 0;
  color: #f1e6cf;
}
h3 {
  margin: 12px 0 16px;
  font-size: 22px;
}
small,
.link {
  font: 14px system-ui;
  color: var(--honey);
}
section {
  overflow: auto;
  overscroll-behavior: contain;
  padding: 22px 26px;
  line-height: 1.9;
  scrollbar-color: #70604a transparent;
}
p {
  white-space: pre-line;
  margin: 0.5em 0 1em;
}
.transcript {
  font-size: 18px;
  line-height: 2.1;
}
article {
  border-left: 2px solid #bc8b44;
  background: #0c121a;
  margin-bottom: 14px;
  padding: 12px 16px;
}
article p {
  margin-bottom: 0;
}
.row {
  display: block;
  width: 100%;
  padding: 11px 12px;
  text-align: left;
  border-bottom: 1px solid #ffffff18;
}
.row.selected,
.row:hover,
.stamp button:hover,
.dismiss:hover,
.link:hover {
  background: #daa65a18;
  color: #ffc26d;
}
.split {
  display: grid;
  grid-template-columns: minmax(145px, 29%) 1fr;
  gap: 20px;
}
.split aside {
  background: #0a1016;
  overflow: auto;
  max-height: 53dvh;
  position: sticky;
  top: 0;
}
.split .ng-btn {
  margin-top: 16px;
}
.dismiss {
  font: 27px system-ui;
  color: #dccdb0;
}
label,
.stamp {
  min-height: 44px;
}
.stamp small {
  width: 80px;
  flex: none;
}
.stamp button {
  padding: 0;
  text-align: left;
}
select {
  background: #121921;
  border: 1px solid #806644;
  color: #eed4a1;
  padding: 6px;
  font: inherit;
  max-width: 50%;
}
input {
  accent-color: #dba658;
  cursor: pointer;
}
.portrait {
  float: right;
  max-width: 30%;
  height: 145px;
  object-fit: cover;
  object-position: top;
}
@media (max-width: 600px) {
  section {
    padding: 16px;
  }
  .split {
    display: block;
  }
  .split aside {
    display: flex;
    margin-bottom: 12px;
  }
  .split aside button {
    white-space: nowrap;
  }
  .stamp small {
    width: 62px;
  }
}
</style>
