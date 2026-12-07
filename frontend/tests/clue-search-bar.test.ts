import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import EvidencePanel from '../src/components/evidence/EvidencePanel.vue'
import InterrogationPanel from '../src/components/interrogation/InterrogationPanel.vue'
import {
  ALL_CLUES_FILTER,
  classifyClues,
  evidenceConflictLabels,
  filterCluesByCharacter,
} from '../src/composables/clueFilter'
import { useGameStore } from '../src/stores/game'
import type {
  EvidenceView,
  KnownInformation,
  RelationshipNode,
  SessionView,
} from '../src/api/types'
import {
  caseSummary,
  conversationPage,
  evidence,
  json,
  npc,
  sessionView,
  stubFetch,
} from './fixtures'

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => vi.unstubAllGlobals())

function sampleNodes(): RelationshipNode[] {
  return [
    { character_id: 'NPC01', name: '沈砚', role: '副研究员', public_identity: '副研究员' },
    { character_id: 'VICTIM', name: '陆衡', role: '死者', public_identity: '研究所负责人' },
    { character_id: 'NPC02', name: '许岚', role: '档案管理员', public_identity: '档案管理员' },
  ]
}

function sampleEvidence(): EvidenceView[] {
  return [
    evidence({
      evidence_id: 'E01',
      name: '门禁刷卡日志',
      kind: 'DIGITAL',
      content: '21:14 持 01 号工作卡进入档案室，登记人为沈砚。',
      source: { kind: 'SCENE', id: 'S01', label: '档案室门禁终端' },
      key_badge: true,
      known_conflicts: [{ kind: 'KNOWLEDGE', id: 'K01' }],
    }),
    evidence({
      evidence_id: 'E02',
      name: '沾灰铜镇纸',
      kind: 'PHYSICAL',
      content: '书桌角落发现的金属镇纸。',
      source: { kind: 'SCENE', id: 'S01', label: '陆衡办公桌' },
      links: [{ character_id: 'VICTIM', role: 'owner' }],
    }),
    evidence({
      evidence_id: 'E03',
      name: '借阅移交联',
      kind: 'DOCUMENT',
      content: '夜间值守记录页，末尾有补签。',
      source: { kind: 'NPC', id: 'NPC02', label: '借阅柜台' },
      links: [{ participant_ids: ['NPC01'] }],
    }),
  ]
}

function sampleTestimony(): KnownInformation[] {
  return [
    {
      information_ref: { kind: 'KNOWLEDGE', id: 'K01' },
      content: '21:00 后从未离开过资料室。',
      assertion_kind: 'TESTIMONY',
      source: { kind: 'NPC', id: 'NPC01', label: '沈砚' },
      credibility: 'UNVERIFIED',
      discovered_at: '2026-10-12T00:00:00Z',
      known_conflicts: [],
    },
  ]
}

function seededSession(overrides: Partial<SessionView> = {}): SessionView {
  const base = sessionView({
    phase: 'INTERROGATION',
    state_version: 5,
    active_npc_id: 'NPC01',
    available_actions: [
      'SET_INTERROGATION',
      'END_INTERROGATION',
      'CHAT',
      'ASK_TOPIC',
      'PRESENT_EVIDENCE',
      'POINT_CONTRADICTION',
    ],
  })
  return {
    ...base,
    evidence: sampleEvidence(),
    known_information: sampleTestimony(),
    relationships: { nodes: sampleNodes(), edges: [] },
    npcs: [
      npc({
        npc_id: 'NPC01',
        name: '沈砚',
        public_identity: '副研究员',
        is_active: true,
        emotion: 'DEFENSIVE',
        display_state: 'PRESSURED',
        fixed_statement: '21:00 后我一直在资料室。',
        presented_evidence_ids: [],
        topics: [{ topic_id: 'Q01', label: '停电时行踪', asked: false }],
      }),
      npc({
        npc_id: 'NPC02',
        name: '许岚',
        public_identity: '档案管理员',
        is_active: false,
        presented_evidence_ids: ['E02'],
      }),
    ],
    ...overrides,
  }
}

describe('clueFilter composable', () => {
  it('orders ALL, victim, then suspects and classifies evidence using public fields only', () => {
    const view = seededSession()
    const classified = classifyClues(view.evidence, view.relationships.nodes, view.npcs)

    expect(classified.filters.map((f) => [f.id, f.kind, f.count])).toEqual([
      [ALL_CLUES_FILTER, 'all', 3],
      ['VICTIM', 'victim', 1], // E02 matched by source.label + links.character_id
      ['NPC01', 'suspect', 2], // E01 matched by content; E03 matched by links.participant_ids
      ['NPC02', 'suspect', 2], // E03 matched by source.id; E02 matched by presented_evidence_ids
    ])

    expect(
      filterCluesByCharacter(view.evidence, 'NPC01', classified).map((item) => item.evidence_id),
    ).toEqual(['E01', 'E03'])
    expect(
      filterCluesByCharacter(view.evidence, 'VICTIM', classified).map((item) => item.evidence_id),
    ).toEqual(['E02'])
    expect(
      filterCluesByCharacter(view.evidence, ALL_CLUES_FILTER, classified).map(
        (item) => item.evidence_id,
      ),
    ).toEqual(['E01', 'E02', 'E03'])
  })

  it('falls back gracefully to NpcView list when relationship nodes are empty', () => {
    const ev = [
      evidence({ evidence_id: 'E10', name: '陈秘书备忘', content: '普通记录' }),
      evidence({ evidence_id: 'E11', name: '列车票', content: '无署名的票根' }),
    ]
    const npcs = [npc({ npc_id: 'NPC_A', name: '陈秘书', presented_evidence_ids: ['E11'] })]
    const classified = classifyClues(ev, [], npcs)

    expect(classified.filters.map((f) => [f.id, f.name, f.count])).toEqual([
      ['ALL', '全部', 2],
      ['NPC_A', '陈秘书', 2],
    ])
  })

  it('resolves conflict labels from known information, timeline events, and evidence', () => {
    const ev = evidence({
      evidence_id: 'E01',
      known_conflicts: [
        { kind: 'KNOWLEDGE', id: 'K01' },
        { kind: 'TIMELINE_EVENT', id: 'T01' },
        { kind: 'EVIDENCE', id: 'E02' },
        { kind: 'KNOWLEDGE', id: 'K99' },
      ],
    })
    const labels = evidenceConflictLabels(
      ev,
      sampleTestimony(),
      [
        {
          timeline_event_id: 'T01',
          title: '资料室停电',
          description: '',
          scene_id: 'S02',
          participant_ids: ['NPC01'],
          time_precision: 'EXACT',
          time_start_minutes: 1274,
          time_end_minutes: 1274,
          time_label: '21:14',
          assertion_kind: 'FACT',
          source: { kind: 'PUBLIC', id: null, label: '公开信息' },
          credibility: 'VERIFIED',
          discovered_at: null,
          known_conflicts: [],
        },
      ],
      [evidence({ evidence_id: 'E02', name: '铜镇纸' })],
    )
    expect(labels).toEqual([
      '与沈砚口供「21:00 后从未离开过资料室。」存在矛盾',
      '与时间线「资料室停电（21:14）」存在矛盾',
      '与证物「E02 · 铜镇纸」存在矛盾',
      '与记录 K99 存在已知矛盾',
    ])
  })
})

describe('EvidencePanel (Crimaster 3-tier Clue Search Bar)', () => {
  it('navigates with prev/next buttons and ArrowLeft/ArrowRight, shows conflict callout and key badge', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const game = useGameStore(pinia)
    game.view = seededSession()

    const wrapper = mount(EvidencePanel, {
      global: { plugins: [pinia] },
      attachTo: document.body,
    })

    // First clue selected by default with key badge and crimson conflict callout
    const detail = () => wrapper.get('[data-testid="evidence-detail"]')
    expect(detail().text()).toContain('门禁刷卡日志')
    expect(detail().text()).toContain('电子证物 · E01')
    expect(wrapper.find('[data-testid="evidence-key-badge"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="evidence-conflict-callout"]').text()).toContain(
      '与沈砚口供「21:00 后从未离开过资料室。」存在矛盾',
    )
    // Standalone mode does not show present CTA, and preserves testimony log
    expect(wrapper.find('[data-testid="clue-present-btn"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="testimony-log"]').text()).toContain(
      '21:00 后从未离开过资料室。',
    )

    // Next button steps to E02 (no conflicts, no key badge)
    await wrapper.get('[data-testid="evidence-next"]').trigger('click')
    expect(detail().text()).toContain('沾灰铜镇纸')
    expect(wrapper.find('[data-testid="evidence-conflict-callout"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="evidence-key-badge"]').exists()).toBe(false)

    // Keyboard ArrowRight steps to E03; ArrowLeft returns to E02
    await detail().trigger('keydown', { key: 'ArrowRight' })
    expect(detail().text()).toContain('借阅移交联')
    await detail().trigger('keydown', { key: 'ArrowLeft' })
    expect(detail().text()).toContain('沾灰铜镇纸')

    // Every button has an accessible name, polaroid filters rely on visible text (WCAG 2.5.3),
    // and generic spans carry no prohibited aria-label.
    for (const btn of wrapper.findAll('button')) {
      const name = btn.text().trim() || btn.attributes('aria-label') || ''
      expect(name.length, btn.html()).toBeGreaterThan(0)
    }
    for (const filterBtn of wrapper.findAll('.polaroid-filter')) {
      expect(filterBtn.attributes('aria-label')).toBeUndefined()
      expect(filterBtn.text()).toContain('条线索')
    }
    expect(wrapper.get('.card-counter').attributes('aria-label')).toBeUndefined()
    wrapper.unmount()
  })

  it('filters by character polaroids and renders graceful empty states', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const game = useGameStore(pinia)
    const view = seededSession()
    view.npcs.push(npc({ npc_id: 'NPC03', name: '周启', public_identity: '工程维护员' }))
    game.view = view

    const wrapper = mount(EvidencePanel, {
      global: { plugins: [pinia] },
      attachTo: document.body,
    })

    // Filter to VICTIM -> only E02 visible
    await wrapper.get('[data-testid="clue-filter-VICTIM"]').trigger('click')
    expect(wrapper.get('[data-testid="clue-filter-VICTIM"]').attributes('aria-pressed')).toBe(
      'true',
    )
    expect(
      wrapper.findAll('[data-testid^="evidence-E"]').map((b) => b.attributes('data-testid')),
    ).toEqual(['evidence-E02'])
    expect(wrapper.get('[data-testid="evidence-detail"]').text()).toContain('沾灰铜镇纸')

    // Filter to NPC03 (0 matching clues) -> empty state + working reset button
    await wrapper.get('[data-testid="clue-filter-NPC03"]').trigger('click')
    expect(wrapper.get('[data-testid="evidence-empty"]').text()).toContain('暂无关联证物')
    await wrapper.get('[data-testid="evidence-reset-filter"]').trigger('click')
    expect(wrapper.findAll('[data-testid^="evidence-E"]')).toHaveLength(3)

    // Completely empty evidence bag -> graceful empty state
    game.view = { ...view, evidence: [] }
    await flushPromises()
    expect(wrapper.get('[data-testid="evidence-empty"]').text()).toContain('尚未取得证据')
    wrapper.unmount()
  })

  it('emits present in presentable mode and disables already-presented or busy clues', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const game = useGameStore(pinia)
    game.view = seededSession()

    const wrapper = mount(EvidencePanel, {
      props: {
        presentable: true,
        activeNpcId: 'NPC01',
        busy: false,
        canPresent: true,
        presentedIds: ['E02'],
      },
      global: { plugins: [pinia] },
      attachTo: document.body,
    })

    // Embedded mode omits the standalone testimony log
    expect(wrapper.find('[data-testid="testimony-log"]').exists()).toBe(false)

    // E01 is not presented yet -> enabled CTA emits present('E01')
    const cta = () => wrapper.get('[data-testid="clue-present-btn"]')
    expect(cta().text()).toContain('出示此证物')
    expect(cta().attributes('disabled')).toBeUndefined()
    await cta().trigger('click')
    expect(wrapper.emitted('present')).toEqual([['E01']])

    // Selecting E02 (in presentedIds) disables CTA and shows "已出示"
    await wrapper.get('[data-testid="evidence-E02"]').trigger('click')
    expect(cta().text()).toContain('已出示')
    expect(cta().attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-testid="slot-presented-badge"]').exists()).toBe(true)

    // Busy disables presenting E01
    await wrapper.setProps({ busy: true })
    await wrapper.get('[data-testid="evidence-E01"]').trigger('click')
    expect(cta().attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('falls back to SVG silhouette cleanly when portrait art is missing or fails to load', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const game = useGameStore(pinia)
    const view = seededSession()
    view.session.case_id = 'case_002'
    game.view = view

    const wrapper = mount(EvidencePanel, {
      global: { plugins: [pinia] },
      attachTo: document.body,
    })

    expect(wrapper.find('[data-testid="clue-filter-NPC01"] img').exists()).toBe(false)
    expect(wrapper.find('[data-testid="clue-filter-NPC01"] svg').exists()).toBe(true)
    wrapper.unmount()
  })
})

describe('InterrogationPanel split-view linkage & guardrails', () => {
  const sessionPath = '/api/v1/sessions/00000000-0000-4000-8000-000000000001'

  it('links left Clue Search Bar presentation directly to game.present and hides numeric scores', async () => {
    const view = seededSession()
    const presentedPayloads: unknown[] = []
    stubFetch({
      'POST /api/v1/visitors': () => json(200, { current_session_id: view.session.session_id }),
      'GET /api/v1/cases': () => json(200, { items: [caseSummary] }),
      'GET /api/v1/sessions/current': () =>
        json(200, { current_session_id: view.session.session_id, session: view }),
      [`GET ${sessionPath}/npcs/NPC01/conversations?limit=20`]: () => conversationPage([]),
      [`POST ${sessionPath}/npcs/NPC01/evidence-presentations`]: (init) => {
        presentedPayloads.push(JSON.parse(String(init?.body ?? '{}')))
        return json(201, {
          request_id: 'r1',
          session_id: view.session.session_id,
          business_status: 'COMMITTED',
          state_changed: true,
          state_version_before: 5,
          result_state_version: 6,
          phase_after: 'INTERROGATION',
          saved_at: '2026-10-12T00:00:00Z',
          data: {
            fixed_reply: '我需要解释一下。',
            outcome: { reason_code: 'PROGRESS_UPDATED', summary: '对方神情动摇。' },
          },
          conversation: null,
        })
      },
    })

    const pinia = createPinia()
    setActivePinia(pinia)
    const game = useGameStore(pinia)
    await game.init()

    const wrapper = mount(InterrogationPanel, {
      global: { plugins: [pinia] },
      attachTo: document.body,
    })
    await flushPromises()

    // Desktop split-view opens Clue Search Bar on the left by default
    expect(wrapper.get('[data-testid="interrogation-clue-pane"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-testid="toggle-clue-pane"]').attributes('aria-expanded')).toBe('true')

    // Qualitative psychological status tags only — zero numeric trust/pressure scores
    expect(wrapper.get('[data-testid="suspect-display-state"]').text()).toBe('动摇')
    expect(wrapper.get('[data-testid="suspect-emotion-cue"]').text()).toBe('言辞防备')
    expect(wrapper.get('.person').text()).not.toMatch(/\d+/)

    // Clicking "出示此证物" on parchment showcase immediately submits evidence presentation
    await wrapper.get('[data-testid="clue-present-btn"]').trigger('click')
    await flushPromises()
    expect(presentedPayloads).toEqual([{ evidence_id: 'E01' }])

    // Collapse & expand left clue pane cleanly
    await wrapper.get('[data-testid="collapse-clue-pane"]').trigger('click')
    expect(wrapper.get('[data-testid="interrogation-clue-pane"]').isVisible()).toBe(false)
    expect(wrapper.get('[data-testid="toggle-clue-pane"]').attributes('aria-expanded')).toBe(
      'false',
    )
    await wrapper.get('[data-testid="toggle-clue-pane"]').trigger('click')
    expect(wrapper.get('[data-testid="interrogation-clue-pane"]').isVisible()).toBe(true)

    // In contradiction mode, clicking a clue in the left bar pre-selects that evidence radio
    await wrapper.get('[data-testid="move-contradict"]').trigger('click')
    await wrapper.get('[data-testid="evidence-E02"]').trigger('click')
    const radio = wrapper.get('[data-testid="cite-evidence-E02"] input').element as HTMLInputElement
    expect(radio.checked).toBe(true)

    // Every button inside InterrogationPanel has an accessible name
    for (const btn of wrapper.findAll('button')) {
      const name = btn.text().trim() || btn.attributes('aria-label') || ''
      expect(name.length, btn.html()).toBeGreaterThan(0)
    }
    wrapper.unmount()
  })

  it('starts with clue tray collapsed on narrow viewports (< 960px) and toggles cleanly', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width: 959px'),
      media: query,
    }))
    const pinia = createPinia()
    setActivePinia(pinia)
    const game = useGameStore(pinia)
    game.view = seededSession()

    const wrapper = mount(InterrogationPanel, {
      global: { plugins: [pinia] },
      attachTo: document.body,
    })

    expect(wrapper.get('[data-testid="interrogation-clue-pane"]').isVisible()).toBe(false)
    expect(wrapper.get('[data-testid="toggle-clue-pane"]').attributes('aria-expanded')).toBe(
      'false',
    )

    await wrapper.get('[data-testid="toggle-clue-pane"]').trigger('click')
    expect(wrapper.get('[data-testid="interrogation-clue-pane"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-testid="toggle-clue-pane"]').attributes('aria-expanded')).toBe('true')
    wrapper.unmount()
  })

  it('ignores Enter during IME composition and submits on regular Enter', async () => {
    const view = seededSession()
    const sentMessages: unknown[] = []
    stubFetch({
      'POST /api/v1/visitors': () => json(200, { current_session_id: view.session.session_id }),
      'GET /api/v1/cases': () => json(200, { items: [caseSummary] }),
      'GET /api/v1/sessions/current': () =>
        json(200, { current_session_id: view.session.session_id, session: view }),
      [`GET ${sessionPath}/npcs/NPC01/conversations?limit=20`]: () => conversationPage([]),
      [`POST ${sessionPath}/npcs/NPC01/conversations`]: (init) => {
        sentMessages.push(JSON.parse(String(init?.body ?? '{}')))
        return json(201, {
          request_id: 'r2',
          session_id: view.session.session_id,
          business_status: 'COMMITTED',
          state_changed: true,
          state_version_before: 5,
          result_state_version: 6,
          phase_after: 'INTERROGATION',
          saved_at: '2026-10-12T00:00:00Z',
          data: { conversation_id: 'c1' },
          conversation: null,
        })
      },
    })

    const pinia = createPinia()
    setActivePinia(pinia)
    const game = useGameStore(pinia)
    await game.init()

    const wrapper = mount(InterrogationPanel, {
      global: { plugins: [pinia] },
      attachTo: document.body,
    })
    await flushPromises()

    const input = wrapper.get('[data-testid="chat-input"]')
    await input.setValue('昨晚你在哪？')
    await input.trigger('keyup', { key: 'Enter', isComposing: true })
    await flushPromises()
    expect(sentMessages).toEqual([])

    await input.trigger('keyup', { key: 'Enter', isComposing: false })
    await flushPromises()
    expect(sentMessages).toEqual([{ message: '昨晚你在哪？' }])
    wrapper.unmount()
  })
})
