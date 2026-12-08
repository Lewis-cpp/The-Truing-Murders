import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { ElPopconfirm } from 'element-plus'
import GameView from '../src/views/GameView.vue'
import { useGameStore } from '../src/stores/game'
import type { KnownInformation, NpcView, SessionView } from '../src/api/types'
import {
  caseSummary,
  continueSavedCase,
  conversation,
  conversationPage,
  emptyDraft,
  evidence,
  json,
  npc,
  sessionView,
  stubFetch,
} from './fixtures'

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => vi.unstubAllGlobals())

const base = {
  'POST /api/v1/visitors': () => json(201, { current_session_id: null }),
  'GET /api/v1/cases': () => json(200, { items: [caseSummary] }),
}
const session = '/api/v1/sessions/00000000-0000-4000-8000-000000000001'
const log = `GET ${session}/npcs/NPC01/conversations?limit=20`
const questions = `POST ${session}/npcs/NPC01/questions`

function testimony(id: string, kind: string, sourceId: string | null): KnownInformation {
  return {
    information_ref: { kind: 'KNOWLEDGE', id },
    content: `${id} 的内容`,
    assertion_kind: 'TESTIMONY',
    source: { kind, id: sourceId, label: kind === 'NPC' ? '甲' : '案件公开信息' },
    credibility: 'UNVERIFIED',
    discovered_at: null,
    known_conflicts: [],
  }
}

function interrogation(state: Partial<NpcView> = {}, version = 5): SessionView {
  const view = sessionView({
    phase: 'INTERROGATION',
    state_version: version,
    active_npc_id: 'NPC01',
    available_actions: [
      'SET_INTERROGATION',
      'END_INTERROGATION',
      'CHAT',
      'ASK_TOPIC',
      'PRESENT_EVIDENCE',
      'POINT_CONTRADICTION',
      'OPEN_ACCUSATION',
      'RESTART',
    ],
  })
  view.npcs = [
    npc({
      is_active: true,
      fixed_statement: '我一直在休息区。',
      topics: [{ topic_id: 'Q01', label: '丢了什么？', asked: false }],
      ...state,
    }),
  ]
  view.evidence = [evidence()]
  return view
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

function button(wrapper: VueWrapper, text: string) {
  return wrapper.findAll('button').find((b) => b.text() === text)!
}

async function openRoom(wrapper: VueWrapper, sceneId = 'S01') {
  await wrapper.get(`[data-testid="room-${sceneId}"]`).trigger('click')
  await flushPromises()
}

async function investigateInRoom(wrapper: VueWrapper, sceneId = 'S01', actionId = 'A01') {
  await openRoom(wrapper, sceneId)
  await wrapper.get(`[data-testid="action-${actionId}"]`).trigger('click')
  await flushPromises()
  await wrapper.get('[data-testid="inspect-complete"]').trigger('click')
  await flushPromises()
}

async function mountView() {
  const wrapper = mount(GameView, { global: { plugins: [createPinia()] }, attachTo: document.body })
  await flushPromises()
  await continueSavedCase(wrapper)
  return wrapper
}

describe('interrogation', () => {
  it('plays the reply, marks it into the dossier, then lets a topic answer take the stage', async () => {
    const after = interrogation({ topics: [{ topic_id: 'Q01', label: '丢了什么？', asked: true }] })
    after.known_information = [testimony('K03', 'NPC', 'NPC01')]
    const requests: ReturnType<typeof sent>[] = []
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation(), after),
      [log]: () => conversationPage([conversation(1, '丢了什么？', '肯定是被偷了。')]),
      [questions]: (init) => {
        requests.push(sent(init))
        return json(
          201,
          result({
            conversation_id: 'round-topic',
          }),
        )
      },
    })
    const wrapper = await mountView()
    // 已有回复已经上台，可以记入卷宗
    expect(wrapper.get('[data-testid="adv-line"]').text()).toContain('肯定是被偷了。')
    const mark = wrapper.get('[data-testid="record-dialogue-quote"]')
    await mark.trigger('click')
    expect(mark.attributes('aria-pressed')).toBe('true')
    await wrapper.get('[data-testid="dossier-toggle"]').trigger('click')
    await wrapper.get('[data-testid="rail-tab-testimony"]').trigger('click')
    expect(wrapper.get('[data-testid="dossier-interview-quote"]').text()).toContain(
      '肯定是被偷了。',
    )
    await wrapper.get('[data-testid="dossier-collapse"]').trigger('click')

    // 追问话题：后端只记证词、不生成对话轮次，答案必须自己上台
    await wrapper.get('[data-testid="topic-Q01"]').trigger('click')
    await flushPromises()
    expect(requests).toEqual([{ body: { topic_id: 'Q01' }, version: '5' }])
    expect(wrapper.get('[data-testid="adv-line"]').text()).toContain('K03 的内容')
    wrapper.unmount()
  })

  it('shows both reply sources in character without origin labels', async () => {
    const acted = conversation(2, '昨晚呢？', '（推了推眼镜）在休息区。')
    acted.generation_status = 'COMPLETED'
    acted.fallback_reason = null
    acted.messages[1].origin = 'LLM'
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation()),
      [log]: () => conversationPage([conversation(1, '你好', '晚上好。'), acted]),
    })
    const wrapper = await mountView()
    await wrapper.get('[data-testid="backlog-open"]').trigger('click')
    const transcript = wrapper.get('[data-testid="conversation-log"]').text()
    expect(transcript).toContain('晚上好。')
    expect(transcript).toContain('在休息区。')
    expect(transcript).not.toMatch(/固定回复|AI 演绎/)
    wrapper.unmount()
  })

  it('keeps the accusation to the four questions after recording a quote', async () => {
    const view = interrogation()
    const accusing = sessionView({ phase: 'ACCUSATION', state_version: 6 })
    accusing.evidence = view.evidence
    accusing.accusation_options = {
      suspects: [{ id: 'NPC01', label: '沈砚 · 副研究员' }],
      weapons: [{ id: 'W01', label: '铜镇纸' }],
      motives: [{ id: 'M01', label: '阻止实验造假被移交审计' }],
      process_steps: [{ id: 'P_ENTER', label: '停电期间进入档案室' }],
      process_constraints: { min_steps: 1, max_steps: 5, allow_repeated_steps: false },
    }
    view.known_information = [
      testimony('K01', 'PUBLIC', null),
      testimony('K03', 'NPC', 'NPC01'),
      testimony('K09', 'NPC', 'NPC02'),
    ]
    accusing.known_information = view.known_information
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(view, accusing),
      [log]: () => conversationPage([]),
      [`PUT ${session}/accusation-preparation`]: () => json(201, result({})),
    })
    const wrapper = await mountView()
    await wrapper.get('[data-testid="record-opening-quote"]').trigger('click')
    await wrapper.get('[data-testid="open-accusation"]').trigger('click')
    await flushPromises()
    // 四组必答项仍在：凶手、凶器、动机、作案过程。
    expect(wrapper.find('[data-testid="option-NPC01"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="step-P_ENTER"]').exists()).toBe(true)
    // 引用证据、证词比对本和补充说明已经退役，记录过的证词也不会自动带入表单。
    expect(wrapper.find('[data-testid="cite-check-E03"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="accusation-testimony"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="accusation-explanation"]').exists()).toBe(false)
    localStorage.removeItem('tm-interview-quotes:00000000-0000-4000-8000-000000000001')
    wrapper.unmount()
  })

  it('warns about irrelevant moves and evasion, and clears the transcript on leaving', async () => {
    const evading = interrogation({ is_evading: true, display_state: 'EVADING' })
    const left = sessionView({ phase: 'DEEP_INVESTIGATION', state_version: 7 })
    left.npcs = [npc()]
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation(), evading, left, interrogation({}, 8)),
      [log]: () => conversationPage([conversation(1, '出示', '我现在不想再谈了。')]),
      [questions]: () =>
        json(
          201,
          result({
            fixed_reply: '我现在不想再谈了。',
            outcome: { reason_code: 'NPC_EVADING', summary: '甲开始回避；结束审讯后再来。' },
          }),
        ),
      [`DELETE ${session}/interrogation`]: () => json(200, result({}, 7)),
      [`PUT ${session}/interrogation`]: () => json(201, result({}, 8)),
    })
    const wrapper = await mountView()
    await wrapper.get('[data-testid="topic-Q01"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="status"] .el-alert--warning').text()).toContain('开始回避')
    expect(wrapper.get('[data-testid="npc-NPC01"]').find('.el-tag').text()).toBe('回避中')
    expect(wrapper.text()).toContain('对方在回避。可以结束审讯后再回来。')
    expect(wrapper.get('[data-testid="adv-line"]').text()).toContain('我现在不想再谈了。')
    await wrapper.get('[data-testid="leave-interrogation"]').trigger('click')
    await flushPromises()
    // Outside the interrogation the transcript is gone; the server keeps the rounds.
    expect(wrapper.find('[data-testid="conversation-log"]').exists()).toBe(false)
    await wrapper.get('[data-testid="talk-NPC01"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain('在回避')
    // Re-entering reads the stored history again; it is not a live transcript.
    expect(wrapper.get('[data-testid="adv-line"]').text()).toContain('我现在不想再谈了。')
    wrapper.unmount()
  })
})

describe('unreadable save', () => {
  const unsupported = () =>
    json(409, {
      error: {
        code: 'SAVE_VERSION_UNSUPPORTED',
        message: '当前版本暂时无法读取此存档。存档已保留，可以返回大厅开始新的一局。',
        details: { session_id: 'old-session', state_version: 7 },
        retryable: false,
      },
    })

  it('is kept and replaced by a new game only after confirmation', async () => {
    const requests: ReturnType<typeof sent>[] = []
    const fresh = sessionView()
    let current = unsupported
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': () => current(),
      'POST /api/v1/sessions': (init) => {
        requests.push(sent(init))
        current = () => json(200, { current_session_id: fresh.session.session_id, session: fresh })
        return json(201, result(fresh, 1))
      },
    })
    const wrapper = await mountView()
    expect(wrapper.text()).toContain('当前版本暂时无法读取此存档')
    expect(wrapper.find('.feedback.error').exists()).toBe(false)
    await button(wrapper, '开始新的一局').trigger('click')
    await flushPromises()
    expect(requests).toHaveLength(0)
    wrapper.findComponent(ElPopconfirm).vm.$emit('confirm')
    await flushPromises()
    expect(requests).toEqual([
      {
        body: {
          case_id: 'case_001',
          case_version: '4-full',
          replaces_session_id: 'old-session',
          confirm_restart: true,
        },
        version: '7',
      },
    ])
    expect(wrapper.text()).not.toContain('无法读取')
    await openRoom(wrapper)
    expect(wrapper.text()).toContain('查看备用门禁终端')
    wrapper.unmount()
  })

  it.each(['database', 'network'])(
    'shows a restart %s failure and retries the same request',
    async (failure) => {
      const fresh = sessionView()
      let current = unsupported
      const requests: (ReturnType<typeof sent> & { key: string })[] = []
      stubFetch({
        ...base,
        'GET /api/v1/sessions/current': () => current(),
        'GET *': () => Promise.reject(new TypeError('network')),
        'POST /api/v1/sessions': (init) => {
          requests.push({
            ...sent(init),
            key: (init!.headers as Record<string, string>)['Idempotency-Key'],
          })
          if (requests.length === 1) {
            if (failure === 'network') return Promise.reject(new TypeError('network'))
            return json(503, {
              error: {
                code: 'PERSISTENCE_UNAVAILABLE',
                message: '存档服务暂不可用，本次操作未确认保存。',
                details: {},
                retryable: true,
              },
            })
          }
          current = () =>
            json(200, { current_session_id: fresh.session.session_id, session: fresh })
          return json(201, result(fresh, 1))
        },
      })
      const wrapper = await mountView()
      wrapper.findComponent(ElPopconfirm).vm.$emit('confirm', new MouseEvent('click'))
      await flushPromises()
      expect(wrapper.get('.feedback.error').text()).toContain(
        failure === 'network' ? '网络中断' : '未确认保存',
      )
      expect(wrapper.get('[role="status"]').text()).toBe('')
      expect(wrapper.text()).toContain('当前版本暂时无法读取此存档')

      await button(wrapper, '重试同一操作').trigger('click')
      await flushPromises()
      expect(requests).toHaveLength(2)
      expect(requests[0].key).toBeTruthy()
      expect(requests[1]).toEqual(requests[0])
      expect(wrapper.find('.feedback.error').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('无法读取')
      await openRoom(wrapper)
      expect(wrapper.text()).toContain('查看备用门禁终端')
      wrapper.unmount()
    },
  )

  it('sends the player to the lobby when the server stops reading the save mid-game', async () => {
    const view = sessionView()
    let current = () => json(200, { current_session_id: view.session.session_id, session: view })
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': () => current(),
      [`POST ${session}/scenes/S01/investigations`]: () => {
        current = unsupported
        return unsupported()
      },
    })
    const wrapper = await mountView()
    await investigateInRoom(wrapper)
    await flushPromises()
    expect(wrapper.text()).toContain('当前版本暂时无法读取此存档')
    expect(wrapper.find('.feedback.error').exists()).toBe(false)
    expect(button(wrapper, '开始新的一局').exists()).toBe(true)
    wrapper.unmount()
  })
})

describe('outdated page', () => {
  const second = '00000000-0000-4000-8000-000000000002'

  it('switches to the current game after another tab restarted', async () => {
    const fresh = sessionView({ session_id: second })
    fresh.scenes[0].actions[0].label = '新局的调查点'
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(sessionView(), fresh),
      [`POST ${session}/scenes/S01/investigations`]: () =>
        json(409, {
          error: {
            code: 'SESSION_NOT_CURRENT',
            message: '这是已被替换的旧局，只能查看。',
            details: {},
            retryable: false,
          },
        }),
    })
    const wrapper = await mountView()
    await investigateInRoom(wrapper)
    await flushPromises()
    expect(wrapper.get('.feedback.error').text()).toContain('已被替换')
    await openRoom(wrapper)
    expect(wrapper.text()).toContain('新局的调查点')
    wrapper.unmount()
  })

  it('offers a reload, not a resend, when a saved write cannot be read back', async () => {
    const reads: (SessionView | null)[] = [sessionView(), null, sessionView({ state_version: 2 })]
    const writes: string[] = []
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': () => {
        const view = reads.shift()
        if (!view) return Promise.reject(new TypeError('Failed to fetch'))
        return json(200, { current_session_id: view.session.session_id, session: view })
      },
      [`POST ${session}/scenes/S01/investigations`]: (init) => {
        writes.push(sent(init).version)
        return json(
          201,
          result({ outcome: { reason_code: 'PROGRESS_UPDATED', summary: '获得 E01' } }, 2),
        )
      },
    })
    const wrapper = await mountView()
    await investigateInRoom(wrapper)
    await flushPromises()
    const alert = wrapper.get('.feedback.error').text()
    expect(alert).toContain('操作已保存，但读取最新进度失败')
    expect(alert).not.toContain('Failed to fetch')
    expect(button(wrapper, '重试同一操作')).toBeUndefined()

    await button(wrapper, '重新加载').trigger('click')
    await flushPromises()
    expect(writes).toEqual(['1'])
    expect(wrapper.find('.feedback.error').exists()).toBe(false)
    expect(wrapper.text()).toContain('存档版本 2')
    wrapper.unmount()
  })

  it('starts a restarted game without the old game’s selections', async () => {
    const fresh = interrogation({}, 1)
    fresh.session.session_id = second
    fresh.evidence = []
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(interrogation(), fresh),
      [log]: () => conversationPage([]),
      [`GET /api/v1/sessions/${second}/npcs/NPC01/conversations?limit=20`]: () =>
        conversationPage([]),
      'POST /api/v1/sessions': () => json(201, result(fresh, 1)),
    })
    const wrapper = await mountView()
    await wrapper.get('[data-testid="record-opening-quote"]').trigger('click')
    await flushPromises()

    // Restarting lives in the settings modal since the v3.0 HUD.
    await wrapper.get('[data-testid="open-settings"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="restart-game"]').trigger('click')
    await wrapper.get('[data-testid="confirm-restart"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('.feedback.error').exists()).toBe(false)
    expect(wrapper.get('[data-testid="record-opening-quote"]').attributes('aria-pressed')).toBe(
      'false',
    )
    localStorage.removeItem('tm-interview-quotes:00000000-0000-4000-8000-000000000001')
    wrapper.unmount()
  })

  it('starts a fresh transcript after leaving through the accusation form', async () => {
    let rounds: ReturnType<typeof conversation>[] = []
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': views(
        interrogation(),
        interrogation({}, 6),
        sessionView({ phase: 'ACCUSATION', state_version: 7 }),
        sessionView({ state_version: 8 }),
        interrogation({}, 9),
      ),
      [log]: () => conversationPage(rounds),
      [`POST ${session}/npcs/NPC01/conversations`]: () =>
        json(201, result({ conversation_id: '00000000-0000-4000-8000-0000000001001' }, 6)),
      [`PUT ${session}/accusation-preparation`]: () => json(201, result({}, 7)),
      [`DELETE ${session}/accusation-preparation`]: () => json(200, result({}, 8)),
      [`PUT ${session}/interrogation`]: () => json(201, result({}, 9)),
    })
    const game = useGameStore()
    await game.init()
    expect(game.conversations).toEqual([])
    rounds = [conversation(1, '你在哪里？', '我一直在休息区。')]
    await game.chat('NPC01', '你在哪里？')
    expect(game.conversations).toHaveLength(1)
    expect(game.conversations[0].messages[1].content).toBe('我一直在休息区。')

    await game.openAccusation()
    expect(game.conversations).toEqual([])
    await game.cancelAccusation()
    await game.talk('NPC01')
    expect(game.view?.session.state_version).toBe(9)
    // Re-entering loads the stored history again instead of an in-memory transcript.
    expect(game.conversations).toHaveLength(1)
    expect(game.view?.accusation_draft).toEqual(emptyDraft())
  })
})
