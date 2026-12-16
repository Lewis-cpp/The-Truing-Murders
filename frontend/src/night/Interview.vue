<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useAudio } from '../composables/useAudio'
import { askNight } from '../api/client'
import { useNight, P, D, C, SAY, by, art, portrait, reply, type Turn } from './game'
import {
  questions,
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
const available = computed(() => D.filter((a) => a.p === p.value && g.can(a.id)).map((a) => a.id))
const askable = computed(() => available.value.filter((id) => questions[id]))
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
const log = ref<HTMLElement>()
const input = ref<HTMLInputElement>()
const pending = ref('')
const hint = ref('')
const locked = computed(() => !!pending.value || g.busy)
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
  void scrollToLatest(true)
}

function exit() {
  if (g.busy) return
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
  request?.abort()
  request = undefined
  draft.value = pending.value = hint.value = ''
  picker.value = null
  void scrollToLatest()
}
onMounted(() => {
  window.addEventListener('keydown', keydown)
  void scrollToLatest()
})
watch(p, reset)
onBeforeUnmount(() => {
  closed = true
  request?.abort()
  window.removeEventListener('keydown', keydown)
})

async function act(id: string, ask: string, kind: string, card?: number) {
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
    answer: g.textOf(id),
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
  hint.value = ''
  void scrollToLatest()
  const ctl = new AbortController()
  request = ctl
  let success = false
  try {
    const opts = askable.value
    let id = exactMatch(question, opts)
    let text: string | undefined
    if (person === 7 && !g.has('parting') && leadsWitness(question)) {
      // A leading question cannot earn independent testimony.
      text = '你把话都替我说完了。你到底想问什么？'
    } else if (!id) {
      const local = localMatch(question, opts)
      const timer = setTimeout(() => ctl.abort(), 10000)
      try {
        const res = await askNight(
          { p: person, question, available: opts, log: [...g.s.log] },
          ctl.signal,
        )
        id = res.action && opts.includes(res.action) ? res.action : local
        if (!id && res.ai && res.text) text = res.text
      } catch {
        id = local
      } finally {
        clearTimeout(timer)
      }
    }
    if (closed || p.value !== person || request !== ctl) return
    if (id && g.can(id)) {
      success = await act(id, question, '自由追问')
      return
    }
    if (!text) {
      const previous = localMatch(
        question,
        records.value.flatMap((t) => (t.id ? [t.id] : [])),
      )
      const old = previous && by(previous).v
      text = old ? '关于这件事，我的说法没有变。' : noAnswer[person - 4]
    }
    storeTurn({ p: person, kind: '自由追问', ask: question, answer: text })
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

function prompt() {
  if (locked.value) return
  const options = askable.value
  if (options.length) {
    const pos = options.findIndex((id) => questions[id] === draft.value)
    draft.value = questions[options[(pos + 1) % options.length]]
    input.value?.focus({ preventScroll: true })
    return
  }
  const action = available.value[0]
  hint.value = action
    ? challengeRules[action]
      ? '回看这个人的说法，试试「指出矛盾」。'
      : '有新材料可以核对，试试「出示证物」。'
    : '暂时没有新问法。可以换个人问，或点右上角的「调查思路」。'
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
    '我说的是那次进资料室的事。你有那天的画面，就直接拿给我看。',
    '你问的是那通电话？这能说明我听到了什么吗？',
    '你再看看时间。你手上的材料，能说明我那时在哪儿吗？',
    '这跟我刚才说的，有什么对不上的？',
  ][p.value - 4]
  storeTurn({ p: p.value, ask: label, kind: '指出矛盾', answer })
  hint.value = '这两份记录还不足以说明矛盾，可以换一组再试。'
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
    <img class="portrait" :src="portrait(p, g.mood(p))" :alt="who" draggable="false" />
    <nav class="interview-nav">
      <button :disabled="g.busy" data-testid="return-board" title="返回案情板 (Q)" @click="exit">
        <InterviewIcon name="back" />返回案情板
      </button>
      <button @click="g.modal = 'hint'"><InterviewIcon name="hint" />调查思路</button>
    </nav>
    <aside aria-label="审讯卷宗">
      <button
        v-for="[key, label] in rail"
        :key="key"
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
        ><span>态度&nbsp; {{ g.attitude(p) }}</span>
      </header>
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
      <div v-if="deciding" class="closing">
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
            @input="hint = ''"
            @keydown.enter="
              ($event.isComposing || $event.keyCode === 229) && $event.preventDefault()
            "
          />
          <button type="button" data-testid="question-hint" :disabled="locked" @click="prompt">
            提示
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
