<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useAudio } from '../composables/useAudio'
import { askNight } from '../api/client'
import { useNight, P, D, C, SAY, references, by, art, portrait, reply, type Turn } from './game'
import {
  presents,
  challengeRules,
  exactMatch,
  leadsWitness,
  localMatch,
  noAnswer,
  refusal,
} from './InterviewRules'
import InterviewIcon from './InterviewIcon.vue'
import CaseText from './CaseText.vue'
import InterviewPicker from './InterviewPicker.vue'
defineOptions({ name: 'NightInterview' })
const g = useNight()
const audio = useAudio()
const p = computed(() => g.s.p)
const who = computed(() => P[p.value])
const records = computed(() => g.s.turns.filter((t) => t.p === p.value))
let visitStart = records.value.length
const ending = ref(false)
let exitTimer: number | undefined

function recentTopics() {
  const turns = records.value
  const start = Math.max(0, turns.length - 2)
  return turns.slice(start).flatMap((t, i) => {
    const topic = t.focus || t.id
    // Keep case context across visits, but never carry over impatience.
    if (!topic || (start + i < visitStart && ['outside', 'privacy'].includes(topic))) return []
    return [topic]
  })
}
// Show a momentary reaction, without changing progress or rewriting the case's attitude.
const expression = computed(() => {
  const focus = records.value.at(-1)?.focus
  const base = g.mood(p.value)
  if (ending.value) return { face: base === 'shaken' ? base : 'tense', label: '不耐烦' }
  if (focus === 'comfort') return { face: base === 'shaken' ? 'tense' : 'calm', label: '稍缓' }
  if (focus === 'accuse' || focus === 'privacy')
    return { face: base === 'shaken' ? base : 'tense', label: '戒备' }
  return { face: base, label: g.attitude(p.value) }
})
const available = computed(() => D.filter((a) => a.p === p.value && g.can(a.id)).map((a) => a.id))
const askable = computed(() => available.value.filter((id) => by(id).ask))
const samplesOpen = ref(false)
const samples = computed(() => {
  const options = references[p.value] ?? []
  const suggested = records.value.at(-1)?.suggestion
  const phrase = suggested && askable.value.includes(suggested) && by(suggested).ask
  return phrase && options.includes(phrase)
    ? [phrase, ...options.filter((q) => q !== phrase)]
    : options
})
const tabs = [
  ['file', '出示证物'],
  ['question', '自由追问'],
  ['challenge', '指出矛盾'],
] as const
const rail = [
  ['file', '证物'],
  ['testimony', '证词'],
  ['timeline', '时间线'],
  ['people', '人物'],
] as const
const picker = ref<'file' | 'challenge' | null>(null)
const draft = ref('')
const picked = ref(false)
const log = ref<HTMLElement>()
const input = ref<HTMLInputElement>()
const pending = ref('')
const hint = ref('')
const locked = computed(() => ending.value || !!pending.value || g.busy)
const deciding = computed(() => p.value === 7 && g.has('last') && g.s.choice < 0)
let request: AbortController | undefined
let closed = false

function lines(turn: Turn) {
  if (!turn.id) return [{ name: who.value, text: turn.answer.replace(/^“(.+)”$/, '$1') }]
  const text = turn.answer
  let speaker = who.value
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^(我|沈砚|林澄|周启|许岚)\s+(.+)/)
      if (match) speaker = match[1]
      else if (!line.startsWith('“')) {
        speaker = who.value
        return { name: '', text: line }
      }
      return { name: speaker, text: (match?.[2] ?? line).replace(/^“(.+)”$/, '$1') }
    })
    .filter(
      (line, i) => i !== 0 || line.name !== '我' || turn.kind !== '自由追问' || turn.id === 'plea',
    )
}

async function scrollToLatest(fromStart = false) {
  await nextTick()
  const panel = log.value
  if (!panel) return
  const last = panel.querySelector<HTMLElement>('article:last-of-type')
  if (fromStart && last && last.offsetHeight > panel.clientHeight) panel.scrollTop = last.offsetTop
  else panel.scrollTop = panel.scrollHeight
}

function storeTurn(turn: Turn) {
  g.talk(turn)
  hint.value = ''
  if (turn.focus === 'endTalk') {
    ending.value = true
    samplesOpen.value = false
    exitTimer = window.setTimeout(exit, 5200)
  }
  void scrollToLatest(!ending.value)
}

function exit() {
  if (g.busy) return
  window.clearTimeout(exitTimer)
  request?.abort()
  g.board()
}
function keydown(e: KeyboardEvent) {
  if (
    e.repeat ||
    e.isComposing ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    g.modal ||
    e.key.toLowerCase() !== 'q' ||
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement
  )
    return
  e.preventDefault()
  if (picker.value) picker.value = null
  else exit()
}
function reset() {
  window.clearTimeout(exitTimer)
  ending.value = false
  visitStart = records.value.length
  request?.abort()
  request = undefined
  draft.value = pending.value = hint.value = ''
  picked.value = false
  samplesOpen.value = false
  picker.value = null
  void scrollToLatest()
}
function fitTranscript() {
  void scrollToLatest(!pending.value && !ending.value)
}
onMounted(() => {
  window.addEventListener('keydown', keydown)
  window.addEventListener('resize', fitTranscript)
  void scrollToLatest()
})
watch(p, reset)
watch(samplesOpen, fitTranscript)
onBeforeUnmount(() => {
  window.clearTimeout(exitTimer)
  closed = true
  request?.abort()
  window.removeEventListener('keydown', keydown)
  window.removeEventListener('resize', fitTranscript)
})

async function act(id: string, ask: string, kind: string, card?: number, direction?: string) {
  const person = p.value
  const before = g.attitude(person)
  if (!(await g.act(id))) return false
  if (closed || person !== p.value) return false
  audio.playSfx(kind === '指出矛盾' && g.has(id) ? 'challenge' : 'evidence')
  storeTurn({
    p: person,
    id,
    ask,
    kind,
    answer: (direction ? direction + '\n' : '') + g.textOf(id, kind === '自由追问'),
    before,
    after: g.attitude(person),
    card,
  })
  return true
}

async function send() {
  const question = draft.value.trim()
  if (!question || locked.value || deciding.value) return
  const person = p.value
  pending.value = question
  draft.value = ''
  picked.value = false
  hint.value = ''
  void scrollToLatest()
  const ctl = new AbortController()
  request = ctl
  let success = false
  try {
    const opts = askable.value
    let id: string | undefined
    let text: string | undefined
    let focus: string | undefined
    let direction: string | undefined
    if (person === 7 && !g.has('parting') && leadsWitness(question)) {
      // A leading question cannot earn independent testimony.
      text = '你都替我把话说完了。'
    } else {
      const recent = recentTopics()
      const timer = setTimeout(() => ctl.abort(), 10000)
      try {
        const res = await askNight(
          { p: person, question, available: opts, log: [...g.s.log], recent },
          ctl.signal,
        )
        if (res.action && opts.includes(res.action)) {
          id = res.action
          direction = res.direction
        } else if (res.text) {
          // Dialogue is display-only, even for an AI-generated aside.
          text = res.text
          focus = res.focus
        }
      } catch {
        // The unconfirmed local match below can suggest a question, never issue testimony.
      } finally {
        clearTimeout(timer)
      }
    }
    if (closed || p.value !== person || request !== ctl) return
    // Only an exact, currently offered question can bypass a failed request.
    if (!text && !id) id = exactMatch(question, opts.map(by))
    if (id && g.can(id)) {
      success = await act(id, question, '自由追问', undefined, direction)
      return
    }
    const suggestion = text ? undefined : localMatch(question, opts)
    storeTurn({
      p: person,
      kind: '自由追问',
      ask: question,
      answer: text || noAnswer[person - 4],
      focus,
      suggestion,
    })
    success = true
  } finally {
    if (request === ctl) {
      pending.value = ''
      request = undefined
      if (!success) draft.value = question
      await nextTick()
      if (!closed && !deciding.value && success) input.value?.focus({ preventScroll: true })
    }
  }
}

function editDraft() {
  hint.value = ''
  picked.value = false
}

function prefill(question: string) {
  picked.value = !!question
  draft.value = question
  input.value?.focus({ preventScroll: true })
}

async function present(card: number) {
  if (locked.value || !g.ids.includes(card)) return
  const label = '出示《' + C[card] + '》'
  const options = Object.keys(presents).filter(
    (id) => available.value.includes(id) && presents[id].includes(card),
  )
  const id = options.find((x) => x === 'out' || x === 'relief') ?? options[0]
  if (id) {
    if (await act(id, label, '出示证物', card)) picker.value = null
    return
  }
  const known = records.value.some(
    (t) => t.card === card || (t.id && presents[t.id]?.includes(card)),
  )
  storeTurn({
    p: p.value,
    ask: label,
    kind: '出示证物',
    answer: known ? '这份材料我们已经谈过了，我没有别的补充。' : refusal[p.value - 4],
  })
  picker.value = null
}

async function challenge(claim: string, material: string) {
  if (locked.value || !g.has(material)) return
  const rule = Object.entries(challengeRules).find(
    ([id, r]) => r.p === p.value && r.claim === claim && r.proof.includes(material) && g.can(id),
  )
  const source = by(material)
  const label =
    '用《' +
    C[source.c] +
    '》中的「' +
    source.name +
    '」核对' +
    (claim === 'initial' ? '初询笔录' : '「' + by(claim).name + '」')
  if (rule) {
    if (await act(rule[0], label, '指出矛盾', source.c)) picker.value = null
    return
  }
  const answer = [
    '这跟我说的那件事，对不上吧。',
    '我听到的就是我刚才说的那些。',
    '我不明白这跟我的说法哪里矛盾。',
    '这跟我刚才说的，有什么对不上的？',
  ][p.value - 4]
  storeTurn({ p: p.value, ask: label, kind: '指出矛盾', answer })
  hint.value = '这两份记录还不足以说明矛盾。'
  picker.value = null
}

function answer(index: number) {
  if (!deciding.value) return
  g.s.choice = index
  storeTurn({ p: p.value, kind: '自由追问', ask: reply[index][0], answer: reply[index][1] })
}
</script>

<template>
  <section
    class="interview"
    :style="{ backgroundImage: 'url(' + art('scene_interrogation') + ')' }"
    :aria-label="'审讯' + who"
  >
    <img class="portrait" :src="portrait(p, expression.face)" :alt="who" draggable="false" />
    <nav class="interview-nav">
      <button :disabled="g.busy" data-testid="return-board" title="返回案情板 (Q)" @click="exit">
        <InterviewIcon name="back" />返回案情板
      </button>
    </nav>
    <aside aria-label="审讯卷宗">
      <button
        v-for="[key, label] in rail"
        :key="key"
        :disabled="locked"
        @click="
          () => {
            g.person = p
            g.modal = key
          }
        "
      >
        <InterviewIcon :name="key" />{{ label }}
      </button>
    </aside>
    <section
      class="conversation"
      :class="{ extended: (records.at(-1)?.answer.split('\n').length || 0) >= 4 && !pending }"
    >
      <header>
        <b>{{ who }}</b
        ><span>态度&nbsp; {{ expression.label }}</span>
      </header>
      <div class="interview-body" :class="{ reviewing: samplesOpen && !deciding }">
        <div
          ref="log"
          class="transcript"
          role="log"
          aria-label="审讯记录，滚轮翻看之前的对话"
          tabindex="0"
        >
          <article :class="{ latest: !records.length }">
            <div class="line">
              <strong>{{ who }}</strong>
              <CaseText :text="SAY[p - 4]" />
            </div>
          </article>
          <article
            v-for="(turn, i) in records"
            :key="i"
            :class="{ latest: i === records.length - 1 }"
            :data-action="turn.id"
          >
            <div class="line me">
              <strong>我</strong><span>{{ turn.ask }}</span>
            </div>
            <div
              v-for="(line, k) in lines(turn)"
              :key="k"
              class="line"
              :class="{ me: line.name === '我', stage: !line.name }"
            >
              <strong>{{ line.name }}</strong>
              <CaseText :text="line.text" />
            </div>
            <div v-if="turn.id" class="change">
              <span v-if="turn.after !== turn.before">{{ turn.before }} → {{ turn.after }}</span>
              <span>已记录 · {{ C[by(turn.id).c] }}</span>
            </div>
          </article>
          <div v-if="pending" class="waiting">
            <div class="line me">
              <strong>我</strong><span>{{ pending }}</span>
            </div>
            <div class="line">
              <strong>{{ who }}</strong
              ><span>……</span>
            </div>
          </div>
        </div>
        <section
          v-if="samplesOpen && !deciding"
          id="sample-questions"
          class="samples"
          aria-label="参考问法"
        >
          <div class="samples-title"><b>参考问法</b><span>前提有真有假</span></div>
          <p v-if="draft && !picked">已有草稿，清空后可选用问句。</p>
          <button
            v-for="(sample, i) in samples"
            :key="sample"
            type="button"
            class="sample"
            :disabled="locked || (!!draft && !picked)"
            :aria-pressed="picked && sample === draft"
            @click="prefill(sample === draft ? '' : sample)"
          >
            <span aria-hidden="true">{{ i + 1 }}</span
            ><span>{{ sample }}</span>
          </button>
        </section>
      </div>
      <p v-if="ending" class="end-talk" role="status">对话已结束，即将返回案情板</p>
      <div v-else-if="deciding" class="closing">
        <button v-for="(option, i) in reply" :key="i" @click="answer(i)">{{ option[0] }}</button>
      </div>
      <template v-else>
        <p v-if="hint" class="tip" role="status" @click="hint = ''">{{ hint }}</p>
        <div class="modes">
          <button
            v-for="[key, label] in tabs"
            :key="key"
            :data-testid="'interview-' + key"
            :class="{ active: key === (picker || 'question') }"
            :disabled="locked"
            @click="key === 'question' ? input?.focus() : (picker = key)"
          >
            <InterviewIcon :name="key" />{{ label }}
          </button>
        </div>
        <form @submit.prevent="send">
          <input
            ref="input"
            v-model="draft"
            maxlength="500"
            :disabled="locked"
            autocomplete="off"
            aria-label="自由追问"
            placeholder="输入你的问题…"
            @input="editDraft"
            @keydown.enter="
              ($event.isComposing || $event.keyCode === 229) && $event.preventDefault()
            "
          />
          <button
            type="button"
            class="samples-toggle"
            data-testid="question-hint"
            :aria-expanded="samplesOpen"
            :aria-controls="samplesOpen ? 'sample-questions' : undefined"
            aria-label="参考问法"
            @click="samplesOpen = !samplesOpen"
          >
            <span>参考</span>问法
          </button>
          <button class="send" data-testid="question-send" :disabled="locked">
            {{ locked ? '等待中' : '发送' }}
          </button>
        </form>
      </template>
    </section>
    <InterviewPicker
      v-if="picker"
      :mode="picker"
      @close="picker = null"
      @present="present"
      @challenge="challenge"
    />
  </section>
</template>
<style scoped src="./Interview.css"></style>
