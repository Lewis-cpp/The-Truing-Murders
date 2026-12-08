import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import GameView from '../src/views/GameView.vue'
import { useStageStore } from '../src/stores/stage'
import type { NpcView, SessionView } from '../src/api/types'
import {
  caseSummary,
  continueSavedCase,
  conversation,
  conversationPage,
  evidence,
  json,
  npc,
  sessionView,
  stubFetch,
} from './fixtures'

const base = {
  'POST /api/v1/visitors': () => json(201, { current_session_id: null }),
  'GET /api/v1/cases': () => json(200, { items: [caseSummary] }),
}
const session = '/api/v1/sessions/00000000-0000-4000-8000-000000000001'
const log = `GET ${session}/npcs/NPC01/conversations?limit=20`
const questions = `POST ${session}/npcs/NPC01/questions`
const presentations = `POST ${session}/npcs/NPC01/evidence-presentations`

function interrogation(overrides: Partial<NpcView> = {}): SessionView {
  const view = sessionView({
    phase: 'INTERROGATION',
    state_version: 5,
    active_npc_id: 'NPC01',
    available_actions: [
      'SET_INTERROGATION',
      'END_INTERROGATION',
      'ASK_TOPIC',
      'PRESENT_EVIDENCE',
      'OPEN_ACCUSATION',
      'RESTART',
    ],
  })
  view.npcs = [
    npc({
      is_active: true,
      fixed_statement: '我一直在休息区。',
      topics: [{ topic_id: 'Q01', label: '丢了什么？', asked: false }],
      ...overrides,
    }),
  ]
  view.evidence = [
    evidence({
      evidence_id: 'E01',
      name: '备用门禁记录',
      kind: 'DIGITAL',
      content: '21:10 进入档案室。',
    }),
  ]
  return view
}

/** Serves the given views in order; the last one repeats. */
function views(...items: SessionView[]) {
  return () => {
    const view = items.length > 1 ? items.shift()! : items[0]
    return json(200, { current_session_id: view.session.session_id, session: view })
  }
}

function sent(init: RequestInit | undefined) {
  const headers = init!.headers as Record<string, string>
  return { body: JSON.parse(init!.body as string), version: headers['X-Expected-State-Version'] }
}

function result(data: unknown, version = 6) {
  return {
    request_id: 'r',
    session_id: '00000000-0000-4000-8000-000000000001',
    business_status: 'COMMITTED',
    state_changed: true,
    state_version_before: version - 1,
    result_state_version: version,
    phase_after: 'INTERROGATION',
    saved_at: '2026-10-12T00:00:00Z',
    data,
    conversation: null,
  }
}

let pinia: Pinia
async function mountView() {
  pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(GameView, { global: { plugins: [pinia] }, attachTo: document.body })
  await flushPromises()
  await continueSavedCase(wrapper)
  return wrapper
}

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('审讯 ADV 界面', () => {
  it('不再提供自由输入框，提问只走话题选项', async () => {
    const requests: ReturnType<typeof sent>[] = []
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation()),
      [log]: () => conversationPage([conversation(1, '丢了什么？', '肯定是被偷了。')]),
      [questions]: (init) => {
        requests.push(sent(init))
        return json(201, result({ conversation_id: 'r1' }))
      },
    })
    const wrapper = await mountView()
    expect(wrapper.find('[data-testid="chat-input"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="chat-send"]').exists()).toBe(false)
    await wrapper.get('[data-testid="topic-Q01"]').trigger('click')
    await flushPromises()
    expect(requests).toEqual([{ body: { topic_id: 'Q01' }, version: '5' }])
    wrapper.unmount()
  })

  it('案件没有预设话题时，追问整行不出现', async () => {
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation({ topics: [] })),
      [log]: () => conversationPage([]),
    })
    const wrapper = await mountView()
    expect(wrapper.find('[data-testid="topic-row"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('2D 勘查时展示渐变融合立绘，3D 现场隐藏立绘', async () => {
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation()),
      [log]: () => conversationPage([]),
    })
    const wrapper = await mountView()
    const stage = useStageStore(pinia)
    stage.viewMode = 'board'
    await flushPromises()
    expect(wrapper.get('[data-testid="sprite"] img').attributes('src')).toContain('npc01_calm.webp')

    stage.viewMode = 'world3d'
    await flushPromises()
    expect(wrapper.find('[data-testid="sprite"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('卷宗默认收成窄条，展开后才能从证物页出示', async () => {
    const requests: ReturnType<typeof sent>[] = []
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation()),
      [log]: () => conversationPage([]),
      [presentations]: (init) => {
        requests.push(sent(init))
        return json(201, result({ conversation_id: 'r1' }))
      },
    })
    const wrapper = await mountView()
    expect(wrapper.get('[data-testid="dossier-toggle"]').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('[data-testid="dossier-panel"]').exists()).toBe(false)

    await wrapper.get('[data-testid="dossier-toggle"]').trigger('click')
    expect(wrapper.get('[data-testid="dossier-toggle"]').attributes('aria-expanded')).toBe('true')

    await wrapper.get('[data-testid="present-E01"]').trigger('click')
    await flushPromises()
    expect(requests).toEqual([{ body: { evidence_id: 'E01' }, version: '5' }])
    wrapper.unmount()
  })

  it('证物卡演完后消失，窄条自动收起', async () => {
    vi.useFakeTimers()
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation()),
      [log]: () => conversationPage([]),
      [presentations]: () => json(201, result({ conversation_id: 'r1' })),
    })
    const wrapper = await mountView()
    await wrapper.get('[data-testid="dossier-toggle"]').trigger('click')
    await wrapper.get('[data-testid="present-E01"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.get('[data-testid="present-card"]').text()).toContain('备用门禁记录')

    await vi.advanceTimersByTimeAsync(1200)
    expect(wrapper.find('[data-testid="present-card"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="dossier-toggle"]').attributes('aria-expanded')).toBe('false')
    wrapper.unmount()
  })

  it('长回答按页演出，点击文本框翻到下一页', async () => {
    const long = '甲'.repeat(400)
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation()),
      [log]: () => conversationPage([conversation(1, '丢了什么？', long)]),
    })
    const wrapper = await mountView()
    expect(wrapper.get('[data-testid="adv-page"]').text()).toBe('第 1 / 2 页')
    expect(wrapper.get('[data-testid="adv-line"]').text()).toBe('甲'.repeat(240))

    await wrapper.get('[data-testid="adv-box"]').trigger('click')
    expect(wrapper.get('[data-testid="adv-page"]').text()).toBe('第 2 / 2 页')
    expect(wrapper.get('[data-testid="adv-line"]').text()).toBe('甲'.repeat(160))
    wrapper.unmount()
  })

  it('回看列出全部历史口供，Esc 关闭', async () => {
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation()),
      [log]: () =>
        conversationPage([
          conversation(1, '第一问', '第一答。'),
          conversation(2, '第二问', '第二答。'),
        ]),
    })
    const wrapper = await mountView()
    expect(wrapper.find('[data-testid="backlog"]').exists()).toBe(false)

    await wrapper.get('[data-testid="backlog-open"]').trigger('click')
    const backlog = wrapper.get('[data-testid="backlog"]').text()
    expect(backlog).toContain('第一答。')
    expect(backlog).toContain('第二答。')

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(wrapper.find('[data-testid="backlog"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('自动播放自行翻页，演到末页就停下', async () => {
    vi.useFakeTimers()
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation()),
      [log]: () => conversationPage([conversation(1, '丢了什么？', '甲'.repeat(400))]),
    })
    const wrapper = await mountView()
    await wrapper.get('[data-testid="adv-auto"]').trigger('click')

    await vi.advanceTimersByTimeAsync(1700)
    expect(wrapper.get('[data-testid="adv-page"]').text()).toBe('第 2 / 2 页')
    await vi.advanceTimersByTimeAsync(3400)
    expect(wrapper.get('[data-testid="adv-page"]').text()).toBe('第 2 / 2 页')
    wrapper.unmount()
  })

  it('隐藏 UI 只留台词，卷宗与追问一并让位给场景', async () => {
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation()),
      [log]: () => conversationPage([]),
    })
    const wrapper = await mountView()
    expect(wrapper.find('[data-testid="dossier-rail"]').exists()).toBe(true)

    await wrapper.get('[data-testid="adv-hide-ui"]').trigger('click')
    expect(wrapper.find('[data-testid="dossier-rail"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="topic-row"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="adv-line"]').exists()).toBe(true)

    await wrapper.get('[data-testid="adv-hide-ui"]').trigger('click')
    expect(wrapper.find('[data-testid="dossier-rail"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('追问得到的证词既上台，也进卷宗口供页', async () => {
    const after = interrogation({ topics: [{ topic_id: 'Q01', label: '丢了什么？', asked: true }] })
    after.known_information = [
      {
        information_ref: { kind: 'KNOWLEDGE', id: 'K01' },
        content: '我昨晚一直在休息区。',
        assertion_kind: 'TESTIMONY',
        source: { kind: 'NPC', id: 'NPC01', label: '甲' },
        credibility: 'UNVERIFIED',
        discovered_at: null,
        known_conflicts: [],
      },
    ]
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation(), after),
      [log]: () => conversationPage([]),
      [questions]: () => json(201, result({ conversation_id: 'r1' })),
    })
    const wrapper = await mountView()
    await wrapper.get('[data-testid="topic-Q01"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="adv-line"]').text()).toContain('我昨晚一直在休息区。')

    await wrapper.get('[data-testid="dossier-toggle"]').trigger('click')
    await wrapper.get('[data-testid="rail-tab-testimony"]').trigger('click')
    expect(wrapper.get('[data-testid="dossier-interview-quote"]').text()).toContain(
      '我昨晚一直在休息区。',
    )
    await wrapper.get('[data-testid="dossier-collapse"]').trigger('click')
    await wrapper.get('[data-testid="backlog-open"]').trigger('click')
    expect(wrapper.get('[data-testid="backlog"]').text()).toContain('我昨晚一直在休息区。')
    wrapper.unmount()
  })

  it('记入卷宗的开场陈述出现在口供页', async () => {
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation()),
      [log]: () => conversationPage([]),
    })
    const wrapper = await mountView()
    await wrapper.get('[data-testid="record-opening-quote"]').trigger('click')
    await wrapper.get('[data-testid="dossier-toggle"]').trigger('click')
    await wrapper.get('[data-testid="rail-tab-testimony"]').trigger('click')
    expect(wrapper.get('[data-testid="dossier-interview-quote"]').text()).toContain(
      '我一直在休息区。',
    )
    wrapper.unmount()
  })
})
