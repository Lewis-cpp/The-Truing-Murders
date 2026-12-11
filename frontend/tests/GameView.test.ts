import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import GameView from '../src/views/GameView.vue'
import InstituteWorld3D from '../src/components/explore/InstituteWorld3D.vue'
import { caseSummary, continueSavedCase, json, npc, sessionView, stubFetch } from './fixtures'

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => vi.unstubAllGlobals())

const base = {
  'POST /api/v1/visitors': () => json(201, { current_session_id: null }),
  'GET /api/v1/cases': () => json(200, { items: [caseSummary] }),
}

function mountView() {
  return mount(GameView, { global: { plugins: [createPinia()] }, attachTo: document.body })
}

async function openScene(wrapper: ReturnType<typeof mount>, id: string) {
  const room = wrapper.find(`[data-testid="room-${id}"]`)
  if (room.exists()) await room.trigger('click')
  else await wrapper.get(`[data-testid="location-${id}"]`).trigger('click')
  await flushPromises()
}

describe('game page', () => {
  it('offers the published case when there is no save', async () => {
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': () => json(200, { current_session_id: null, session: null }),
    })
    const wrapper = mountView()
    await flushPromises()
    expect(wrapper.text()).toContain('停电之夜')
    expect(wrapper.text()).toContain('开始调查')
    expect(wrapper.get('[data-testid="case-menu"]').text()).toContain('敬请期待')
    wrapper.unmount()
  })

  it('restores the current save from the server', async () => {
    const view = sessionView({ state_version: 4 })
    stubFetch({
      ...base,
      'GET /api/v1/sessions/current': () =>
        json(200, { current_session_id: view.session.session_id, session: view }),
    })
    const wrapper = mountView()
    await flushPromises()
    expect(wrapper.find('[data-testid="case-menu"]').exists()).toBe(true)
    await continueSavedCase(wrapper)
    expect(wrapper.text()).toContain('存档版本 4')
    await openScene(wrapper, 'S01')
    expect(wrapper.text()).toContain('查看备用门禁终端')
    wrapper.unmount()
  })

  it('shows no success when saving fails and retries with the same key', async () => {
    const view = sessionView()
    const keys: string[] = []
    let attempts = 0
    const fetchMock = stubFetch({
      ...base,
      'GET /api/v1/sessions/current': () =>
        json(200, { current_session_id: view.session.session_id, session: view }),
      [`POST /api/v1/sessions/${view.session.session_id}/scenes/S01/investigations`]: (init) => {
        keys.push((init!.headers as Record<string, string>)['Idempotency-Key'])
        attempts += 1
        if (attempts === 1) {
          return json(503, {
            error: {
              code: 'PERSISTENCE_UNAVAILABLE',
              message: '存档服务暂不可用，本次操作未确认保存。',
              details: {},
              retryable: true,
            },
          })
        }
        return json(201, {
          ...view,
          result_state_version: 2,
          data: { outcome: { summary: '获得 E01 · 备用门禁记录' } },
        })
      },
    })
    const wrapper = mountView()
    await flushPromises()
    await continueSavedCase(wrapper)
    await openScene(wrapper, 'S01')
    await wrapper.get('[data-testid="action-A01"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="inspect-complete"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.feedback.error').text()).toContain('未确认保存')
    expect(wrapper.get('[role="status"]').text()).toBe('')

    await wrapper
      .findAll('button')
      .find((b) => b.text() === '重试同一操作')!
      .trigger('click')
    await flushPromises()
    expect(keys).toHaveLength(2)
    expect(keys[1]).toBe(keys[0])
    // Investigation results stay in the drawer; no page-level success alert.
    expect(wrapper.get('[role="status"]').text()).toBe('')
    expect(wrapper.find('.feedback.error').exists()).toBe(false)
    expect(fetchMock).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('renders selectable h2 case cards under a single h1 on the lobby', async () => {
    const secondCase = {
      case_id: 'case_002',
      case_version: '1',
      title: '夜行卧铺',
      synopsis: '列车包厢命案。',
    }
    let startedCaseId: string | null = null
    stubFetch({
      'POST /api/v1/visitors': () => json(201, { current_session_id: null }),
      'GET /api/v1/cases': () => json(200, { items: [caseSummary, secondCase] }),
      'GET /api/v1/sessions/current': () => json(200, { current_session_id: null, session: null }),
      'POST /api/v1/sessions': (init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { case_id: string }
        startedCaseId = body.case_id
        const next = sessionView({ case_id: body.case_id, case_version: '1', title: '夜行卧铺' })
        return json(201, { result_state_version: 1, data: next })
      },
    })
    const wrapper = mountView()
    await flushPromises()

    await wrapper.get('[data-testid="open-dossier-lobby"]').trigger('click')
    const h1s = wrapper.findAll('h1')
    expect(h1s).toHaveLength(1)
    expect(h1s[0].text()).toBe('悬案卷宗库')

    const cards = wrapper.findAll('.case-card')
    expect(cards).toHaveLength(2)
    expect(cards.map((c) => c.get('h2').text())).toEqual(['停电之夜', '夜行卧铺'])
    expect(cards[0].classes()).toContain('selected')

    await wrapper.get('[data-testid="case-card-case_002"]').trigger('click')
    expect(wrapper.get('[data-testid="case-card-case_002"]').classes()).toContain('selected')
    expect(wrapper.findAll('[data-testid="start-game"]')).toHaveLength(1)

    await wrapper.get('[data-testid="start-game"]').trigger('click')
    await flushPromises()
    expect(startedCaseId).toBe('case_002')
    wrapper.unmount()
  })

  it('does not mount InstituteWorld3D in case_002, investigates directly, and isolates case_001 art', async () => {
    const view = sessionView({
      session_id: '00000000-0000-4000-8000-000000000202',
      case_id: 'case_002',
      case_version: '1',
      title: '夜行卧铺',
      state_version: 2,
    })
    view.scenes = [
      {
        scene_id: 'CAR_01',
        name: '一号软卧车厢',
        description: '包厢门锁完好。',
        visited: false,
        actions: [
          {
            action_id: 'A01',
            label: '检查包厢茶几',
            completed: false,
            enabled: true,
            disabled_reason: null,
          },
        ],
      },
    ]
    view.npcs = [npc({ npc_id: 'NPC01', name: '林乘客' })]

    let directInvestigations = 0
    stubFetch({
      'POST /api/v1/visitors': () => json(201, { current_session_id: view.session.session_id }),
      'GET /api/v1/cases': () =>
        json(200, {
          items: [
            caseSummary,
            { case_id: 'case_002', case_version: '1', title: '夜行卧铺', synopsis: '列车命案' },
          ],
        }),
      'GET /api/v1/sessions/current': () =>
        json(200, { current_session_id: view.session.session_id, session: view }),
      [`POST /api/v1/sessions/${view.session.session_id}/scenes/CAR_01/investigations`]: () => {
        directInvestigations += 1
        return json(201, {
          result_state_version: 3,
          data: { outcome: { reason_code: 'PROGRESS_UPDATED', summary: '获得车厢线索' } },
        })
      },
    })

    const wrapper = mountView()
    await flushPromises()

    await continueSavedCase(wrapper)
    expect(wrapper.findComponent(InstituteWorld3D).exists()).toBe(false)
    expect(wrapper.find('.backdrop img.art').exists()).toBe(false)
    const floorplan = wrapper.get('#floorplan')
    expect(floorplan.attributes('aria-label')).toBe('勘查记录')
    expect(floorplan.get('.eyebrow').text()).toBe('勘查记录')
    expect(wrapper.get('.status').text()).toContain('一号软卧车厢')
    expect(wrapper.get('.status').text()).not.toContain('档案室')

    // The room window hosts the survey; completing the inspection sends the write.
    await openScene(wrapper, 'CAR_01')
    await wrapper.get('[data-testid="action-A01"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="inspect-complete"]').trigger('click')
    await flushPromises()
    expect(directInvestigations).toBe(1)
    expect(wrapper.find('[data-testid="inspect-overlay"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('unmounts and remounts InstituteWorld3D across case_001 -> case_002 -> case_001 and degrades interrogation/accusation/review art cleanly', async () => {
    const view1 = sessionView({
      session_id: '00000000-0000-4000-8000-000000000111',
      case_id: 'case_001',
      state_version: 2,
    })
    const view2 = sessionView({
      session_id: '00000000-0000-4000-8000-000000000222',
      case_id: 'case_002',
      case_version: '1',
      title: '夜行卧铺',
      phase: 'INTERROGATION',
      active_npc_id: 'NPC01',
      state_version: 3,
    })
    view2.npcs = [
      npc({ npc_id: 'NPC01', name: '周列车长', is_active: true, fixed_statement: '一直在巡视。' }),
    ]
    view2.accusation_options.suspects = [{ id: 'NPC01', label: '周列车长' }]
    const view1Again = sessionView({
      session_id: '00000000-0000-4000-8000-000000000333',
      case_id: 'case_001',
      state_version: 2,
    })

    let current = view1
    stubFetch({
      'POST /api/v1/visitors': () => json(201, { current_session_id: current.session.session_id }),
      'GET /api/v1/cases': () =>
        json(200, {
          items: [
            caseSummary,
            { case_id: 'case_002', case_version: '1', title: '夜行卧铺', synopsis: '列车命案' },
          ],
        }),
      'GET /api/v1/sessions/current': () =>
        json(200, { current_session_id: current.session.session_id, session: current }),
      [`GET /api/v1/sessions/${view2.session.session_id}/npcs/NPC01/conversations?limit=20`]: () =>
        json(200, { data: { items: [], next_before_seq: null } }),
      [`GET /api/v1/sessions/${view2.session.session_id}/review`]: () =>
        json(200, {
          data: {
            accusation: {
              content: view2.accusation_draft,
              submitted_at: '2026-12-06T00:00:00Z',
              verdict: {
                category: 'CORRECT',
                score: '100.00',
                max_score: '100.00',
                fixed_explanation: '推理完全成立。',
                criteria: [],
              },
            },
            truth: { labels: {}, explanation: '真相揭晓。', ordered_process_step_ids: [] },
            evidence_chain: [],
            missed_evidence: [],
            fixed_review: '结案。',
          },
        }),
      'POST /api/v1/sessions': (init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { case_id: string }
        current = body.case_id === 'case_002' ? view2 : view1Again
        return json(201, { result_state_version: 2, data: current })
      },
    })

    const wrapper = mountView()
    await flushPromises()
    await continueSavedCase(wrapper)
    expect(wrapper.findComponent(InstituteWorld3D).exists()).toBe(true)

    // Switch to case_002: InstituteWorld3D unmounts; interrogation renders stand-in initial, no image.
    await wrapper.get('[data-testid="open-settings"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="switch-case-case_002"]').trigger('click')
    await wrapper.get('[data-testid="confirm-switch-case_002"]').trigger('click')
    await flushPromises()

    expect(wrapper.findComponent(InstituteWorld3D).exists()).toBe(false)
    expect(wrapper.find('.backdrop img.art').exists()).toBe(false)
    // 没有立绘资产就不演立绘，ADV 画面宁可空出角色位也不摆一个破图或大字母。
    expect(wrapper.find('[data-testid="sprite"]').exists()).toBe(false)

    // Accusation form in case_002 also renders initial placeholder, no portrait img.
    view2.session.phase = 'ACCUSATION'
    view2.session.active_npc_id = null
    await wrapper.vm.$nextTick()
    // Trigger store refresh via direct state check on mounted GameView's Pinia instance
    wrapper.unmount()

    // Verify accusation & review placeholders for case_002 cleanly.
    view2.session.phase = 'ACCUSATION'
    const accWrapper = mountView()
    await flushPromises()
    await continueSavedCase(accWrapper)
    expect(accWrapper.find('.suspect-avatar img').exists()).toBe(false)
    expect(accWrapper.get('.suspect-avatar').text()).toBe('周')
    accWrapper.unmount()

    view2.session.phase = 'REVIEW'
    const revWrapper = mountView()
    await flushPromises()
    await continueSavedCase(revWrapper)
    expect(revWrapper.find('.ending-banner').exists()).toBe(false)
    expect(revWrapper.get('[data-testid="verdict-score"]').text()).toBe('100.00')

    // Switch back from case_002 -> case_001: InstituteWorld3D mounts again cleanly.
    await revWrapper.get('[data-testid="open-settings"]').trigger('click')
    await flushPromises()
    await revWrapper.get('[data-testid="switch-case-case_001"]').trigger('click')
    await revWrapper.get('[data-testid="confirm-switch-case_001"]').trigger('click')
    await flushPromises()
    expect(revWrapper.findComponent(InstituteWorld3D).exists()).toBe(true)
    revWrapper.unmount()
  })
})
