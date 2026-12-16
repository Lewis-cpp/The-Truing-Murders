import { defineStore } from 'pinia'
import { computed, reactive, ref, watch, nextTick } from 'vue'
import { nightRequest, ensureVisitor, getVisitorRecords, get } from '../api/client'
import type { SessionSummary, VisitorRecords, SessionView } from '../api/types'
import { useAudio } from '../composables/useAudio'
import { readStored } from '../composables/storage'

export interface Action {
  id: string
  p: number
  c: number
  name: string
  lines: string
  ask?: string
  chat?: string
  note: string
  w: string
  v: string
}
export interface Turn {
  p: number
  ask: string
  answer: string
  id?: string
  before?: string
  after?: string
  card?: number
  kind?: string
  focus?: string
  suggestion?: string
}
type Page = 'menu' | 'prologue' | 'room' | 'board' | 'interview' | 'vote' | 'result' | 'truth'
export type Modal =
  | ''
  | 'settings'
  | 'hint'
  | 'log'
  | 'people'
  | 'file'
  | 'timeline'
  | 'testimony'
  | 'detail'
  | 'restart'
  | 'old'
  | 'prologue'
  | 'confirm'
  | 'voteIntro'
type Question = [string, string[], string?]
interface Snapshot {
  P: string[]
  C: string[]
  INIT: [number, string][]
  SAY: string[]
  BIO: string[]
  questions: Question[]
  reply: string[][]
  D: Action[]
  references: Record<number, string[]>
  active: string[]
  log: string[]
  queue: string[]
}
interface Result {
  tier: number
  message: string
  finding?: string
  ending?: string
}
export const P = reactive([
  '所长办公室',
  '中央走廊',
  '资料室',
  '配电值班室',
  '林澄',
  '周启',
  '许岚',
  '沈砚',
])
export const roles = ['研究员', '值班工程师', '资料管理员', '项目负责人', '研究所所长']
export const C = reactive<string[]>([]),
  D = reactive<Action[]>([]),
  BIO = reactive<string[]>([]),
  SAY = reactive<string[]>([])
export const references = reactive<Record<number, string[]>>({})
export const reply = reactive<string[][]>([]),
  questions = reactive<Question[]>([])
export const art = (name: string) =>
  import.meta.env.BASE_URL + 'art/' + name + (name.startsWith('night/') ? '.png' : '.webp')
export const portrait = (p: number, mood = 'calm') => art('npc0' + (8 - p) + '_' + mood)
export const by = (id: string) => D.find((a) => a.id === id)!
export const roomNames = ['office', 'corridor', 'reference', 'power']
const key = 'truing-murders:night:v1.10'
function blank() {
  return {
    p: 0,
    room: 0,
    idx: 0,
    choice: -1,
    started: false,
    saveAt: 0,
    choices: [] as string[],
    log: [] as string[],
    queue: [] as string[],
    turns: [] as Turn[],
    links: {} as Record<number, number[]>,
    answers: Array<number>(7).fill(-1),
    proof: [[], [], [], []] as number[][],
    resume: 'prologue' as Page,
    verdict: null as Result | null,
    opened: [] as number[],
    stamped: [] as string[],
    seenVote: false,
    results: [] as { tier: number; date: number }[],
  }
}
function load() {
  try {
    const val = JSON.parse(readStored(key) || 'null')
    if (val && Array.isArray(val.choices) && Array.isArray(val.turns) && val.started) {
      if (!Array.isArray(val.stamped)) {
        val.stamped = Array.isArray(val.log) ? [...val.log] : []
        if (val.opened?.includes(1)) val.stamped.push('frame')
      }
      return { ...blank(), ...val } as ReturnType<typeof blank>
    }
  } catch {
    /* Invalid browser data is never sent to the server. */
  }
  return blank()
}
function replace<T>(target: T[], src: T[]) {
  target.splice(0, target.length, ...src)
}

export const useNight = defineStore('night', () => {
  const s = ref(load()),
    audio = useAudio(),
    page = ref<Page>('menu'),
    modal = ref<Modal>(''),
    person = ref(4),
    result = computed(() => s.value.verdict)
  const ready = ref(false),
    busy = ref(false),
    error = ref(''),
    notice = ref(''),
    saving = ref(true),
    reading = ref(''),
    bonus = ref<string[]>([])
  const init = ref<[number, string][]>([]),
    active = ref<string[]>([]),
    legacy = ref<SessionView | null>(null),
    history = ref<Pick<SessionSummary, 'session_id' | 'title' | 'saved_at'>[]>([]),
    records = ref<VisitorRecords | null>(null),
    legacyError = ref(false)
  let timer: number | undefined,
    boardY = 0,
    boardSelection: number | undefined
  function toast(msg: string) {
    notice.value = msg
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      notice.value = ''
    }, 3700)
  }
  function has(id: string) {
    return s.value.log.includes(id)
  }
  function can(id: string) {
    return active.value.includes(id)
  }
  function textOf(id: string, chat = false) {
    const pos = s.value.log.indexOf(id),
      before = (k: string) => s.value.log.slice(0, pos).includes(k)
    if (pos < 0) return ''
    const lines = (chat && by(id).chat) || by(id).lines
    if (id === 'sale' && before('linend'))
      return '林澄　“那天我发给陆所长的就是这张。那张纸我还留着。”\n买方签收了同一批四十盒。'
    if (id === 'split' && before('alone'))
      return lines.replace(
        '我最怕的是你们顺着这一次，翻出以前的账。',
        '我以为只认这一回，你们就不会去翻以前的账。',
      )
    if (id === 'neglect' && before('expert')) {
      if (chat) return '周启　“那天没巡检，签字是后来补的。我到现在都怕是我害死了人。”'
      return '周启　“没做。就漏了一次。你要记就记。我到现在都怕是我害死了人。”'
    }
    return lines
  }
  const cards = computed(() => {
    const out: Record<number, string[]> = {}
    for (const [n, t] of init.value) out[n] = [t]
    for (const id of s.value.log) {
      const a = by(id)
      if (a?.note) (out[a.c] ??= []).push(a.note)
    }
    return out
  })
  const ids = computed(() => [
    ...new Set([
      ...init.value.map(([n]) => n),
      ...s.value.log.map((k) => by(k)?.c).filter((n) => n !== undefined),
    ]),
  ])
  const timeline = computed(() => {
    const ev: string[][] = [
      ['三天前', 'video', '林澄进入资料室'],
      ['三天前', 'reply', '陆衡回复林澄'],
      ['三天前', 'attendance', '周启请假，事后补签'],
      ['上午', 'chat', '陆衡决定次日送审'],
      ['下午', 'visit', '白班接待访客'],
      ['20:38', 'split', '许岚与沈砚发消息'],
      ['20:45', '', '陆衡约许岚取件'],
      ['20:55', 'break', '许岚与沈砚核账'],
      ['20:55', 'job', '林澄与同事在实验区'],
      ['21:03', 'first', '许岚下楼交接'],
      ['21:07', 'assistant', '助理确认例会时间'],
      ['21:08', '', '研究所停电'],
      ['21:09', 'call', '林澄报修'],
      ['21:09', 'guard', '保安见到周启'],
      ['21:11', 'phone', '办公室接到外楼来电'],
      [
        '约 21:12',
        has('echo') ? 'echo' : 'phone',
        has('echo') ? '值班员听到响动，挂断电话' : '通话结束',
      ],
      ['21:18', '', '供电恢复'],
      ['21:18', 'after', '走廊恢复画面'],
      ['21:19', 'first', '许岚结束交接'],
      ['21:22', '', '许岚发现陆衡'],
      ['21:25', '', '许岚报警'],
    ]
    return ev.filter(([, k]) => !k || has(k)).map(([time, id, text]) => ({ time, id, text }))
  })
  function mood(p: number): 'calm' | 'tense' | 'shaken' {
    if (p === 4) return has('linend') ? 'calm' : has('enter') ? 'tense' : 'calm'
    if (p === 5) return has('relief') ? 'shaken' : has('neglect') || has('blame') ? 'tense' : 'calm'
    if (p === 6) return has('split') ? 'shaken' : has('break') || has('slip') ? 'tense' : 'calm'
    return has('refute') ? 'shaken' : has('pressure') || has('topic') ? 'tense' : 'calm'
  }
  function attitude(p: number) {
    return p === 7
      ? has('refute')
        ? '动摇'
        : has('plea')
          ? '防御'
          : has('pressure')
            ? '紧张'
            : has('topic')
              ? '戒备'
              : '悲伤'
      : { calm: '平静', tense: '紧张', shaken: '动摇' }[mood(p)]
  }
  function apply(view: Snapshot) {
    replace(P, view.P)
    replace(C, view.C)
    replace(BIO, view.BIO)
    replace(SAY, view.SAY)
    replace(questions, view.questions)
    replace(reply, view.reply)
    replace(
      D,
      view.D.map((a) => Object.assign({ name: '', lines: '', w: '', v: '', note: '' }, a)),
    )
    Object.assign(references, view.references)
    active.value = view.active
    init.value = view.INIT
    s.value.log = view.log
    s.value.queue = view.queue
  }
  async function boot() {
    if (busy.value) return
    busy.value = true
    error.value = ''
    try {
      await ensureVisitor()
      apply(await nightRequest<Snapshot>('state', { choices: s.value.choices }))
      ready.value = true
      void getVisitorRecords()
        .then((v) => {
          records.value = v
        })
        .catch(() => {
          legacyError.value = true
        })
      void get<typeof history.value>('/api/v1/night/history')
        .then((v) => {
          history.value = v
        })
        .catch(() => {
          legacyError.value = true
        })
    } catch {
      error.value = '未能载入案卷。请确认本机游戏服务和数据库已启动，再重试。'
    } finally {
      busy.value = false
    }
  }
  async function oldRecord(id: string) {
    try {
      legacy.value = null
      legacy.value = await get<SessionView>('/api/v1/night/history/' + encodeURIComponent(id))
    } catch {
      toast('这份记录只保留了结案摘要。')
    }
  }
  watch(
    s,
    () => {
      if (!ready.value || !s.value.started) return
      try {
        localStorage.setItem(key, JSON.stringify(s.value))
        saving.value = true
      } catch {
        saving.value = false
      }
    },
    { deep: true },
  )
  function open(to: Page) {
    if (page.value === 'board' && to !== 'board') {
      boardY = window.scrollY
      boardSelection = s.value.idx
    }
    if (to === 'board' && boardSelection !== undefined) s.value.idx = boardSelection
    bonus.value = []
    notice.value = ''
    modal.value = ''
    if (page.value !== to) audio.stopCue()
    page.value = to
    if (s.value.started && to !== 'menu') {
      s.value.resume = to
      s.value.saveAt = Date.now()
    }
    void nextTick(() => window.scrollTo(0, to === 'board' ? boardY : 0))
  }
  function room(n: number) {
    s.value.room = n
    s.value.p = n
    open('room')
    if (n !== 1) audio.playSfx('door')
  }
  function interview(n: number) {
    s.value.p = n
    person.value = n
    open('interview')
  }
  function boardCard(index: number) {
    boardSelection = index
    board()
    void nextTick(() => document.getElementById('night-section-1')?.scrollIntoView())
  }
  function board() {
    open('board')
  }
  async function start() {
    if (busy.value) return
    busy.value = true
    try {
      const v = await nightRequest<Snapshot>('state', { choices: [] })
      const history = s.value.results
      s.value = blank()
      s.value.results = history
      apply(v)
      boardSelection = undefined
      bonus.value = []
      s.value.started = true
      boardY = 0
      open('prologue')
    } catch {
      toast('新案卷载入失败，原进度仍保留。')
    } finally {
      busy.value = false
    }
  }
  function resume() {
    open(s.value.resume)
  }
  function read(id: string) {
    if (has(id)) {
      reading.value = id
      modal.value = 'detail'
    }
  }
  async function act(id: string) {
    if (busy.value || !can(id)) return false
    busy.value = true
    try {
      const choices = [...s.value.choices, id]
      const v = await nightRequest<Snapshot>('state', { choices })
      bonus.value = s.value.queue.filter((k) => v.log.includes(k))
      s.value.choices = choices
      apply(v)
      s.value.saveAt = Date.now()
      if (has(id)) s.value.idx = by(id).c
      if (bonus.value.length)
        toast('补充材料已送达　' + bonus.value.map((k) => C[by(k).c]).join('、'))
      return true
    } catch {
      toast('本次调查没有保存，请检查连接再试一次。')
      return false
    } finally {
      busy.value = false
    }
  }
  function talk(turn: Turn) {
    s.value.turns.push(turn)
    s.value.saveAt = Date.now()
    const linked = (s.value.links[turn.p] ??= [])
    const card = turn.id && has(turn.id) ? by(turn.id).c : undefined
    for (const n of [card, turn.card])
      if (n !== undefined && cards.value[n] && !linked.includes(n)) linked.push(n)
  }
  async function submit() {
    if (busy.value) return
    busy.value = true
    try {
      const verdict = await nightRequest<Result>('verdict', {
        choices: s.value.choices,
        answers: s.value.answers,
        proof: s.value.proof,
      })
      s.value.verdict = verdict
      s.value.results.unshift({ tier: verdict.tier, date: Date.now() })
      open('result')
      audio.playSfx('verdict')
    } catch {
      toast('提交失败，结案草稿已保留。')
    } finally {
      busy.value = false
    }
  }
  return {
    s,
    ready,
    boot,
    page,
    modal,
    person,
    busy,
    error,
    notice,
    saving,
    reading,
    bonus,
    legacy,
    history,
    legacyError,
    records,
    oldRecord,
    toast,
    has,
    can,
    textOf,
    cards,
    ids,
    timeline,
    mood,
    attitude,
    open,
    room,
    interview,
    board,
    boardCard,
    start,
    resume,
    read,
    act,
    talk,
    result,
    submit,
  }
})
