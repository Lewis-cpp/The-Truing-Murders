import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { nightRequest } from '../src/api/client'
import { useNight } from '../src/night/game'

vi.mock('../src/api/client', () => ({
  ensureVisitor: vi.fn(),
  nightRequest: vi.fn(),
  getVisitorRecords: async () => ({}),
  get: async () => [],
}))

const key = 'truing-murders:night:v1.10'
const request = vi.mocked(nightRequest)
function session() {
  setActivePinia(createPinia())
  return useNight()
}
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  request.mockReset().mockResolvedValue({
    P: [],
    C: [],
    BIO: [],
    SAY: [],
    questions: [],
    reply: [],
    D: [],
    references: {},
    active: [],
    INIT: [],
    log: [],
    queue: [],
  })
})
afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

it('损坏的主档不覆盖有效备份，恢复后另存原始数据', async () => {
  const first = session()
  await first.boot()
  await first.start()
  await nextTick()
  first.board()
  await nextTick()
  const previous = localStorage.getItem(key + ':backup')
  expect(previous).toBeTruthy()
  localStorage.setItem(key, 'broken')
  const next = session()
  await next.boot()
  expect(next.recovery && next.hasBackup).toBe(true)
  expect(localStorage.getItem(key + ':backup')).toBe(previous)
  await next.boot('restore')
  expect(next.page).toBe('prologue')
  expect(
    Object.keys(localStorage).some(
      (k) => k.startsWith(key + ':recovery:') && localStorage.getItem(k) === 'broken',
    ),
  ).toBe(true)
})

it('网络故障只重试，备份写入失败不覆盖原档', async () => {
  const game = session()
  const raw = JSON.stringify({ ...game.s, started: true })
  localStorage.setItem(key, raw)
  request.mockRejectedValueOnce(new Error('offline'))
  await game.boot()
  expect(game.recovery).toBe(false)
  request.mockRejectedValueOnce({ code: 'SAVE_VERSION_UNSUPPORTED' })
  await game.boot()
  expect(game.recovery).toBe(true)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota')
  })
  await game.boot('restart')
  expect(game.ready).toBe(false)
  expect(localStorage.getItem(key)).toBe(raw)
})

it('两份回复一起送达，读档后只清除已查看的一份', async () => {
  const game = session()
  const base = {
    P: [],
    C: [],
    BIO: [],
    SAY: [],
    questions: [],
    reply: [],
    references: {},
    INIT: [],
    D: [
      { id: 'echo', c: 13, note: '电话回访' },
      { id: 'verify', c: 10, note: '来访复核' },
      { id: 'diff', c: 5, note: '核对用量' },
    ],
  }
  const old = { ...game.s, started: true, choices: ['echo', 'verify'], unreadReviews: undefined }
  localStorage.setItem(key, JSON.stringify(old))
  request.mockResolvedValueOnce({ ...base, active: ['diff'], log: [], queue: old.choices })
  await game.boot()
  expect(game.s.unreadReviews).toEqual([])
  const done = { ...base, active: [], log: ['diff', 'echo', 'verify'], queue: [] }
  request.mockResolvedValue(done)
  expect(await game.act('diff')).toBe(true)
  await nextTick()
  expect(game.notice).toContain('补充材料已送达')
  expect(game.unreadReview(13)).toBe('echo')
  expect(game.reviewFor(10, '来访复核')).toBe('verify')
  const reopened = session()
  await reopened.boot()
  expect(reopened.s.unreadReviews).toEqual(['echo', 'verify'])
  expect(reopened.notice).toBe('')
  reopened.markReviewRead('echo')
  await nextTick()
  const last = session()
  await last.boot()
  expect(last.s.unreadReviews).toEqual(['verify'])
  expect(last.reviewFor(13, '电话回访')).toBe('echo')
})
