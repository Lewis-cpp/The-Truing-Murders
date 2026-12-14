<script setup lang="ts">
import CaseText from './CaseText.vue'
import { computed, ref } from 'vue'
import { useNight, C, art, questions, reply } from './game'
defineOptions({ name: 'NightVerdict' })
const g = useNight()
const index = ref(0)
const limits = [1, 2, 1, 2]
const titles = ['错误指控', '证据不足', '案件告破', '真相大白', '完美推理']
const q = computed(() => questions[index.value])
const check = (i: number) => g.s.answers[i] >= 0 && (i >= 4 || g.s.proof[i].length === limits[i])
const ready = computed(() => [0, 1, 2, 3].every(check))
function toggle(n: number) {
  const list = g.s.proof[index.value]
  if (list.includes(n)) list.splice(list.indexOf(n), 1)
  else if (limits[index.value] === 1) list.splice(0, list.length, n)
  else if (list.length < 2) list.push(n)
  else g.toast('这项只能附两份依据，先取消一份再换。')
}
</script>
<template>
  <main
    :style="{
      backgroundImage:
        'linear-gradient(90deg,#070d13f5,#0a1019b8),url(' +
        art(
          g.page === 'vote'
            ? 'night/office'
            : g.result?.tier === 0
              ? 'ending_incorrect'
              : g.result?.tier === 1
                ? 'ending_partial'
                : 'ending_correct',
        ) +
        ')',
    }"
  >
    <header>
      <button class="ng-btn" @click="g.board">‹ 案情板</button><span>澄明研究所 / 停电之夜</span
      ><button class="ng-btn" @click="g.modal = 'file'">查阅卷宗</button>
    </header>
    <section v-if="g.page === 'vote'">
      <h1>结案陈述</h1>
      <p>前四项各选一项判断，附上你查到的依据。后三项为补充调查，选填。草稿自动保存。</p>
      <div class="workspace">
        <nav>
          <button
            v-for="(label, i) in [
              '指控对象',
              '作案动机',
              '停电原因',
              '最后来电',
              '林澄的隐情',
              '周启的证言',
              '许岚的责任',
            ]"
            :key="label"
            :class="{ chosen: index === i }"
            :data-testid="'question-' + i"
            @click="index = i"
          >
            {{ check(i) ? '✓' : '0' + (i + 1) }} {{ label }} <small v-if="i > 3">选填</small>
          </button>
        </nav>
        <article>
          <h2>{{ q[0] }}</h2>
          <button
            v-for="(option, i) in q[1]"
            :key="i"
            :data-testid="'answer-' + i"
            class="option"
            :class="{ chosen: g.s.answers[index] === i }"
            :aria-pressed="g.s.answers[index] === i"
            @click="g.s.answers[index] = i"
          >
            {{ g.s.answers[index] === i ? '◉' : '○' }} {{ option }}
          </button>
          <template v-if="index < 4">
            <h3>附上依据 {{ g.s.proof[index].length }} / {{ limits[index] }}</h3>
            <p>{{ q[2] }}</p>
            <div class="files">
              <button
                v-for="n in g.ids"
                :key="n"
                class="ng-btn"
                :data-testid="'proof-' + n"
                :aria-pressed="g.s.proof[index].includes(n)"
                :class="{ active: g.s.proof[index].includes(n) }"
                @click="toggle(n)"
              >
                {{ g.s.proof[index].includes(n) ? '✓ ' : '' }}{{ C[n] }}
              </button>
            </div>
            <details v-for="n in g.s.proof[index]" :key="n">
              <summary>{{ C[n] }}</summary>
              <p v-for="line in g.cards[n]" :key="line"><CaseText :text="line" /></p>
            </details>
          </template>
          <footer>
            <button v-if="index < 6" class="ng-btn" @click="index++">下一项 →</button
            ><button
              :disabled="g.busy || !ready"
              data-testid="submit-verdict"
              class="ng-btn gold"
              @click="g.modal = 'confirm'"
            >
              {{ ready ? '提交指控' : '请补齐前四项及依据' }}
            </button>
          </footer>
        </article>
      </div>
    </section>
    <section v-else-if="g.result && g.page === 'result'" class="judgment">
      <div class="ng-kicker">调查结论 / 停电之夜</div>
      <h1 data-testid="result-tier">{{ titles[g.result.tier] }}</h1>
      <p>{{ g.result.finding }}</p>
      <p>{{ g.result.message }}</p>
      <footer>
        <button v-if="g.result.tier >= 2" class="ng-btn gold" @click="g.open('truth')">
          还原当晚 →
        </button>
        <button class="ng-btn" @click="g.open('vote')">修改陈述</button
        ><button class="ng-btn" @click="g.board">继续调查</button>
      </footer>
    </section>
    <section v-else class="story">
      <div class="ng-kicker">结案卷宗 / 完整故事</div>
      <h1>停电之夜</h1>
      <p>{{ g.result?.ending }}</p>
      <blockquote>{{ reply[g.s.choice]?.[2] || '相框仍旧朝着陆衡的座位。' }}</blockquote>
      <footer>
        <button class="ng-btn" @click="g.board">返回案情板</button
        ><button class="ng-btn gold" @click="g.open('menu')">回到主菜单</button>
      </footer>
    </section>
  </main>
</template>
<style scoped>
main {
  min-height: 100dvh;
  background-size: cover;
  background-position: center;
  background-attachment: fixed;
  padding-bottom: 8vh;
}
header,
footer {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
header {
  padding: 12px 3vw;
  border-bottom: 1px solid var(--edge);
  justify-content: space-between;
  background: #0b1016db;
  color: #c2ae88;
}
section {
  width: min(92vw, 1100px);
  margin: 5vh auto;
}
h1,
h2,
h3 {
  font-family: var(--song);
  color: #f0e6d3;
  margin: 0.3em 0;
}
h1 {
  font-size: clamp(34px, 3.2vw, 56px);
  letter-spacing: 0.1em;
}
h3 {
  margin-top: 1.4em;
  color: var(--honey);
}
p {
  color: #b7bdc3;
  line-height: 1.9;
  white-space: pre-line;
}
.workspace {
  display: grid;
  grid-template-columns: 230px 1fr;
  gap: 20px;
}
nav,
article {
  background: #111820f7;
  border: 1px solid var(--edge);
  border-radius: 5px;
}
article {
  padding: clamp(16px, 2.6vw, 38px);
}
nav {
  align-self: start;
  padding: 8px;
}
nav button,
.option {
  display: block;
  text-align: left;
  width: 100%;
  padding: 13px;
  border-bottom: 1px solid #ffffff12;
}
nav button:nth-child(4) {
  margin-bottom: 17px;
}
nav button:hover,
.chosen,
.option:hover {
  color: #f5bf68;
  background: #deb0541c;
}
small {
  font-size: 12px;
  color: #aaa;
  float: right;
  margin-top: 4px;
}
.files {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.files button {
  padding: 5px 11px;
  font-size: 14px;
}
details {
  margin-top: 14px;
}
summary {
  cursor: pointer;
  color: #d4bb92;
}
footer {
  margin-top: 32px;
}
.judgment,
.story {
  width: min(88%, 720px);
  font: 20px var(--song);
  margin: 9vh auto;
}
.judgment p,
.story p {
  color: #e4dccc;
}
blockquote {
  margin: 3em 0;
  padding: 1em;
  border-left: 2px solid var(--honey);
  line-height: 2;
  color: #e9bf77;
}
@media (max-width: 730px) {
  header span {
    display: none;
  }
  .workspace {
    display: block;
  }
  nav {
    display: flex;
    overflow: auto;
  }
  nav button {
    white-space: nowrap;
  }
  nav button:nth-child(4) {
    margin: 0;
  }
  small {
    display: none;
  }
}
</style>
