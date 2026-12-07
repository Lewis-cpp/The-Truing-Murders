import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import GameView from '../src/views/GameView.vue'
import InstituteWorld3D from '../src/components/explore/InstituteWorld3D.vue'
import MurderBoard from '../src/components/stage/MurderBoard.vue'
import DetectiveNotes from '../src/components/stage/DetectiveNotes.vue'
import { useGameStore } from '../src/stores/game'
import { useStageStore } from '../src/stores/stage'
import {
  caseSummary,
  continueSavedCase,
  evidence,
  json,
  npc,
  sessionView,
  stubFetch,
} from './fixtures'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

function richView(caseId = 'case_001', overrides: Record<string, unknown> = {}) {
  const view = sessionView({
    case_id: caseId,
    title: caseId === 'case_001' ? '停电之夜' : '夜行列车',
    phase: 'DEEP_INVESTIGATION',
    state_version: 5,
    ...overrides,
  })
  view.intro_text = '暴雨停电夜 21:25，现场突发异常。'
  view.evidence = [
    evidence({ evidence_id: 'E01', name: '备用门禁记录', content: '21:10 刷卡记录。' }),
    evidence({ evidence_id: 'E02', name: '配电室日志', content: '手动拉闸时间异常。' }),
  ]
  view.npcs = [
    npc({
      npc_id: 'NPC01',
      name: '沈砚',
      public_identity: '副研究员',
      display_state: 'PRESSURED',
    }),
    npc({
      npc_id: 'NPC02',
      name: '许岚',
      public_identity: '档案管理员',
      display_state: 'DEFENSIVE',
    }),
    npc({
      npc_id: 'NPC03',
      name: '周启',
      public_identity: '值班电工',
      display_state: 'CALM',
    }),
    npc({
      npc_id: 'NPC04',
      name: '林澄',
      public_identity: '研究助理',
      display_state: 'CALM',
    }),
  ]
  view.relationships = {
    nodes: [
      { character_id: 'VICTIM', name: '陆衡', role: '死者', public_identity: '研究所负责人' },
      { character_id: 'NPC01', name: '沈砚', role: '嫌疑人', public_identity: '副研究员' },
      { character_id: 'NPC02', name: '许岚', role: '嫌疑人', public_identity: '档案管理员' },
      { character_id: 'NPC03', name: '周启', role: '嫌疑人', public_identity: '值班电工' },
      { character_id: 'NPC04', name: '林澄', role: '嫌疑人', public_identity: '研究助理' },
    ],
    edges: [
      {
        relationship_id: 'R01',
        from_character_id: 'NPC01',
        to_character_id: 'VICTIM',
        relationship_type: '上下级',
        directed: true,
        description: '沈砚是陆衡的直接下属。',
        assertion_kind: 'FACT',
        source: { kind: 'PUBLIC', id: null, label: '公开资料' },
        credibility: 'VERIFIED',
        discovered_at: null,
        known_conflicts: [],
      },
      {
        relationship_id: 'R02',
        from_character_id: 'NPC02',
        to_character_id: 'VICTIM',
        relationship_type: '项目争执',
        directed: false,
        description: '曾因档案归档产生争执。',
        assertion_kind: 'TESTIMONY',
        source: { kind: 'NPC', id: 'NPC02', label: '许岚' },
        credibility: 'UNVERIFIED',
        discovered_at: '2026-11-01T00:00:00Z',
        known_conflicts: [],
      },
    ],
  }
  view.timeline = {
    origin_label: '案发当日 00:00',
    items: [
      {
        timeline_event_id: 'T01',
        title: '门禁刷卡记录',
        description: '备用终端日志。',
        scene_id: 'S01',
        participant_ids: ['NPC01'],
        time_precision: 'EXACT',
        time_start_minutes: 1274,
        time_end_minutes: 1274,
        time_label: '21:14',
        assertion_kind: 'FACT',
        source: { kind: 'EVIDENCE', id: 'E01', label: '备用门禁记录' },
        credibility: 'VERIFIED',
        discovered_at: '2026-11-01T00:00:00Z',
        known_conflicts: [{ kind: 'TIMELINE_EVENT', id: 'T02' }],
      },
      {
        timeline_event_id: 'T02',
        title: '沈砚自述未离开办公室',
        description: '口供时间不一致。',
        scene_id: null,
        participant_ids: ['NPC01'],
        time_precision: 'RANGE',
        time_start_minutes: 1270,
        time_end_minutes: 1280,
        time_label: '21:10—21:20',
        assertion_kind: 'TESTIMONY',
        source: { kind: 'NPC', id: 'NPC01', label: '沈砚' },
        credibility: 'UNVERIFIED',
        discovered_at: '2026-11-01T00:00:00Z',
        known_conflicts: [{ kind: 'TIMELINE_EVENT', id: 'T01' }],
      },
    ],
  }
  return view
}

async function mountGame(
  view: ReturnType<typeof sessionView> | null,
  extra: Record<string, (init?: RequestInit) => Response> = {},
) {
  let current = view
  const fetchMock = stubFetch({
    'POST /api/v1/visitors': () =>
      json(201, { current_session_id: current?.session.session_id ?? null }),
    'GET /api/v1/cases': () =>
      json(200, {
        items: [
          caseSummary,
          { case_id: 'case_002', case_version: '1', title: '夜行列车', synopsis: '列车悬案。' },
        ],
      }),
    'GET /api/v1/sessions/current': () =>
      json(200, { current_session_id: current?.session.session_id ?? null, session: current }),
    ...extra,
  })
  const wrapper = mount(GameView, { attachTo: document.body })
  await flushPromises()
  await continueSavedCase(wrapper)
  return { wrapper, fetchMock, setView: (next: typeof view) => (current = next) }
}

describe('Phase 2: Lobby-3D decoupling & stage store coordination', () => {
  it('never mounts InstituteWorld3D or MurderBoard in the lobby when there is no active session', async () => {
    const { wrapper } = await mountGame(null)
    const stage = useStageStore()
    expect(stage.mode).toBe('lobby')
    expect(stage.viewMode).toBe('board')
    expect(wrapper.findComponent(InstituteWorld3D).exists()).toBe(false)
    expect(wrapper.findComponent(MurderBoard).exists()).toBe(false)
    expect(wrapper.find('[data-testid="action-dock"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('defaults 2D cases to board viewMode, guards setViewMode, and tracks notes in overlays', () => {
    const game = useGameStore()
    const stage = useStageStore()

    game.view = richView('case_002')
    expect(stage.viewMode).toBe('board')
    stage.setViewMode('world3d')
    expect(stage.viewMode).toBe('board')
    stage.toggleViewMode()
    expect(stage.viewMode).toBe('board')

    game.view = richView('case_001')
    stage.setViewMode('board')
    expect(stage.viewMode).toBe('board')
    stage.toggleViewMode()
    expect(stage.viewMode).toBe('world3d')
    stage.floorplanOpen = true
    stage.pointerLocked = true
    stage.setViewMode('board')
    expect(stage.floorplanOpen).toBe(false)
    expect(stage.pointerLocked).toBe(false)

    expect(stage.overlays.notes).toBe(false)
    stage.toggleNotes()
    expect(stage.notesOpen).toBe(true)
    expect(stage.overlays.notes).toBe(true)
    stage.toggleNotes(false)
    expect(stage.notesOpen).toBe(false)
    expect(stage.overlays.notes).toBe(false)
  })
})

describe('Phase 2: MurderBoard tactile workspace & polaroid graph', () => {
  it('renders briefing card, smart next-step hint, polaroid graph, edge labels, and enters interrogation on suspect click', async () => {
    const view = richView('case_001')
    let talkedTo: string | null = null
    const { wrapper } = await mountGame(view, {
      [`PUT /api/v1/sessions/${view.session.session_id}/interrogation`]: (init) => {
        talkedTo = (JSON.parse(String(init?.body ?? '{}')) as { npc_id: string }).npc_id
        return json(200, { result_state_version: 6, data: {} })
      },
    })

    const board = wrapper.get('[data-testid="murder-board"]')
    expect(board.get('[data-testid="case-briefing"]').text()).toContain('案情简报 · 停电之夜')
    expect(board.get('[data-testid="case-briefing"]').text()).toContain('暴雨停电夜 21:25')
    expect(board.get('[data-testid="next-step-hint"]').text()).toContain('1 处矛盾')

    // Prominent 3D entry button is present for case_001.
    const enter3d = board.get('[data-testid="enter-world3d"]')
    expect(enter3d.text()).toContain('进入 3D 现场勘查')

    // Victim polaroid + 4 suspect polaroids + SVG strings + edge pills.
    expect(board.get('[data-testid="board-node-VICTIM"]').text()).toContain('陆衡')
    expect(board.get('[data-testid="board-node-VICTIM"]').text()).toContain('死者')
    expect(board.findAll('path.relation-string')).toHaveLength(2)
    expect(board.get('[data-testid="board-edge-R01"]').text()).toBe('上下级')
    expect(board.get('[data-testid="board-edge-R02"]').text()).toBe('项目争执')

    // Portraits use case_001 art and qualitative state labels ONLY (zero numeric scores),
    // and rely on visible button text directly without aria-label mismatch (WCAG 2.5.3).
    const shenYan = board.get('[data-testid="talk-NPC01"]')
    expect(shenYan.attributes('aria-label')).toBeUndefined()
    expect(shenYan.get('img').attributes('src')).toBe('/art/npc01_shaken.webp')
    expect(shenYan.text()).toContain('动摇')
    expect(shenYan.text()).not.toMatch(/\d/)

    // Clicking a contactable suspect polaroid triggers game.talk(npcId).
    await shenYan.trigger('click')
    await flushPromises()
    expect(talkedTo).toBe('NPC01')

    // Replay prologue button works directly from the briefing card.
    await board.get('[data-testid="board-replay-prologue"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="prologue-overlay"]').exists()).toBe(true)

    // The room window owns the survey; the board no longer duplicates scene-list.
    expect(wrapper.findAll('[data-testid="scene-list"]')).toHaveLength(0)
    await board.get('[data-testid="room-S01"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('[data-testid="scene-list"]')).toHaveLength(1)
    expect(wrapper.find('[data-testid="action-A01"]').exists()).toBe(true)

    // Every button on the board & dock has an accessible name.
    for (const btn of wrapper.findAll('button')) {
      const accessibleName = btn.text().trim() || btn.attributes('aria-label') || ''
      expect(accessibleName.length, btn.html()).toBeGreaterThan(0)
    }

    wrapper.unmount()
  })

  it('hides the 3D button and renders vintage silhouette SVG fallbacks for portraitless 2D cases', async () => {
    const view = richView('case_002')
    // 3 suspects + 1 victim layout (matches case_002): none share x=50% with victim.
    view.npcs = view.npcs.slice(0, 3)
    view.relationships.nodes = view.relationships.nodes.slice(0, 4)
    view.timeline.items = []
    view.scenes[0].actions[0].completed = false
    const { wrapper } = await mountGame(view)

    const board = wrapper.get('[data-testid="murder-board"]')
    expect(board.find('[data-testid="enter-world3d"]').exists()).toBe(false)
    expect(wrapper.findComponent(InstituteWorld3D).exists()).toBe(false)

    // Victim centered at 50%/50%; all 3 suspects placed off the victim axis to prevent vertical overlap.
    const victimStyle = board.get('[data-testid="board-node-VICTIM"]').attributes('style') ?? ''
    expect(victimStyle).toContain('left: 50%')
    expect(victimStyle).toContain('top: 50%')
    for (const id of ['NPC01', 'NPC02', 'NPC03']) {
      const style = board.get(`[data-testid="talk-${id}"]`).attributes('style') ?? ''
      expect(style).not.toContain('left: 50%')
    }

    // Suspect polaroids render vintage SVG silhouette with zero case_001 portrait images.
    const suspect = board.get('[data-testid="talk-NPC01"]')
    expect(suspect.find('img').exists()).toBe(false)
    expect(suspect.find('.silhouette-svg').exists()).toBe(true)

    // Smart hint reflects pending scene actions when timeline has no conflicts.
    expect(board.get('[data-testid="next-step-hint"]').text()).toContain('1 处现场勘查点待调查')
    wrapper.unmount()
  })

  it('keeps one talk control per suspect on the 2D board, separate from the 3D drawer', async () => {
    const view = richView('case_001')
    const { wrapper } = await mountGame(view)
    const stage = useStageStore()

    expect(wrapper.findAll('[data-testid="talk-NPC01"]')).toHaveLength(1)

    // The 3D dock drawer is a separate surface: the board unmounts instead of duplicating controls.
    stage.world3d = true
    await flushPromises()
    expect(wrapper.findComponent(MurderBoard).exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="talk-NPC01"]')).toHaveLength(0)
    wrapper.unmount()
  })
})

describe('Phase 3: 2D board workspace sections & floorplan', () => {
  it('replaces the dock with investigation-first board sections', async () => {
    const view = richView('case_001')
    const { wrapper } = await mountGame(view)
    const stage = useStageStore()

    // No bottom dock on the 2D board; every tool is a section in the scroll flow.
    expect(wrapper.find('[data-testid="action-dock"]').exists()).toBe(false)
    for (const id of [
      'board-scenes',
      'board-evidence',
      'polaroid-board',
      'board-timeline',
      'board-accusation',
    ]) {
      expect(wrapper.find(`[data-testid="${id}"]`).exists(), id).toBe(true)
    }
    expect(wrapper.find('[data-testid="board-notes"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="board-relations-timeline"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="evidence-clue-sidebar"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="testimony-log"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="evidence-list"]').exists()).toBe(true)
    expect(wrapper.get('.clue-workbench').classes()).toContain('is-board')
    // Character filters keep their portraits in the compact avatar chips.
    expect(wrapper.get('[data-testid="clue-filter-NPC01"]').find('img').exists()).toBe(true)
    // The confirmed-relationship chart is gone; the timeline lives under the polaroid board.
    expect(wrapper.find('[data-testid="relationship-graph"]').exists()).toBe(false)
    const t01 = wrapper.get('[data-testid="timeline-T01"]')
    expect(t01.text()).toContain('21:14')
    expect(t01.get('.trace-stamp').text()).toBe('已核验')
    expect(t01.attributes('data-participants')).toContain('NPC01')
    expect(t01.find('.trace-person img').exists()).toBe(true)
    expect(t01.find('.trace-conflict').exists()).toBe(true)
    expect(wrapper.get('[data-testid="timeline-T02"] .trace-stamp').text()).toBe('证词')

    // The dock returns only on the 3D floor.
    stage.world3d = true
    await flushPromises()
    expect(wrapper.find('[data-testid="action-dock"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="board-evidence"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows the 2D floorplan and switches scenes from open rooms while locking unopened ones', async () => {
    const view = richView('case_001')
    view.scenes.push({
      scene_id: 'S02',
      name: '资料室',
      description: '借阅柜台上摊着借阅簿。',
      visited: false,
      actions: [
        {
          action_id: 'A05',
          label: '翻阅借阅簿',
          completed: false,
          enabled: true,
          disabled_reason: null,
        },
      ],
    })
    const { wrapper } = await mountGame(view)
    const stage = useStageStore()

    expect(wrapper.find('#floorplan .blueprint').exists()).toBe(true)
    // No player avatar/heading in 2D.
    expect(wrapper.find('#floorplan .you').exists()).toBe(false)
    expect(wrapper.get('[data-testid="room-S01"]').attributes('data-here')).toBeDefined()

    await wrapper.get('[data-testid="room-S02"]').trigger('click')
    await flushPromises()
    expect(stage.sceneId).toBe('S02')
    expect(wrapper.find('[data-testid="room-backdrop"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="room-S02"]').attributes('data-here')).toBeDefined()
    expect(wrapper.find('[data-testid="action-A05"]').exists()).toBe(true)
    await wrapper.get('[data-testid="close-room"]').trigger('click')
    await flushPromises()

    const locked = wrapper.get('[data-testid="room-S03"]')
    expect(locked.attributes('data-locked')).toBeDefined()
    await locked.trigger('click')
    await flushPromises()
    expect(stage.sceneId).toBe('S02')
    expect(wrapper.find('[data-testid="room-backdrop"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('falls back to a location list for cases without a 3D floorplan', async () => {
    const view = richView('case_002')
    const { wrapper } = await mountGame(view)
    expect(wrapper.find('[data-testid="board-scenes"]').exists()).toBe(true)
    expect(wrapper.find('#floorplan .blueprint').exists()).toBe(false)
    expect(wrapper.find('[data-testid="location-list"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="location-S01"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('opens the full accusation form from the board CTA', async () => {
    const view = richView('case_001')
    let accused = 0
    const { wrapper } = await mountGame(view, {
      [`PUT /api/v1/sessions/${view.session.session_id}/accusation-preparation`]: () => {
        accused += 1
        return json(200, { result_state_version: 6, data: {} })
      },
    })
    await wrapper.get('[data-testid="board-accusation-submit"]').trigger('click')
    await flushPromises()
    expect(accused).toBe(1)
    wrapper.unmount()
  })
})

describe('Phase 2: DetectiveNotes persistence, evidence chips & keyboard accessibility', () => {
  it('shows empty evidence hint gracefully when no evidence is discovered yet', async () => {
    const game = useGameStore()
    const stage = useStageStore()
    game.view = sessionView({ case_id: 'case_002' })
    stage.toggleNotes(true)

    const wrapper = mount(DetectiveNotes, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.text()).toContain('尚未发现证物')
    await wrapper.get('[data-testid="close-notes"]').trigger('click')
    await flushPromises()
    expect(stage.notesOpen).toBe(false)
    wrapper.unmount()
  })
})

describe('Phase 2: Dock on the 3D floor & 3D/Board mode switching', () => {
  it('keeps the four dock tools on the 3D floor and the same tools as 2D board sections', async () => {
    const view = richView('case_001')
    let accused = 0
    const { wrapper } = await mountGame(view, {
      [`PUT /api/v1/sessions/${view.session.session_id}/accusation-preparation`]: () => {
        accused += 1
        return json(200, { result_state_version: 6, data: {} })
      },
    })
    const stage = useStageStore()

    // 2D board: no dock, tools live as sections.
    expect(wrapper.find('[data-testid="action-dock"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="board-evidence"]').exists()).toBe(true)

    // 3D floor: the dock returns; board sections are not mounted.
    stage.setViewMode('world3d')
    stage.world3d = true
    await flushPromises()
    expect(wrapper.findComponent(MurderBoard).exists()).toBe(false)
    expect(wrapper.find('[data-testid="action-dock"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="board-evidence"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="open-accusation"]')).toHaveLength(0)
    expect(wrapper.findAll('[data-testid="dock-accusation"]')).toHaveLength(1)

    // Dock buttons: evidence, timeline, notes.
    await wrapper.get('[data-testid="dock-evidence"]').trigger('click')
    expect(stage.dossier).toBe('evidence')
    await wrapper.get('[data-testid="dock-timeline"]').trigger('click')
    expect(stage.dossier).toBe('board')
    expect(wrapper.get('[data-testid="dock-timeline"]').text()).toContain('1处矛盾')
    await wrapper.get('[data-testid="dock-notes"]').trigger('click')
    expect(stage.notesOpen).toBe(true)

    // Return to the board with the HUD's `返回案情板`; the dock disappears with the 3D world.
    stage.dossier = null
    stage.notesOpen = false
    await wrapper.get('[data-testid="switch-to-board"]').trigger('click')
    await flushPromises()
    expect(stage.viewMode).toBe('board')
    expect(wrapper.findComponent(InstituteWorld3D).exists()).toBe(false)
    expect(wrapper.findComponent(MurderBoard).exists()).toBe(true)
    expect(wrapper.find('[data-testid="action-dock"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="board-accusation"]').exists()).toBe(true)

    // Entering 3D remounts the engine and the dock.
    await wrapper.get('[data-testid="enter-world3d"]').trigger('click')
    await flushPromises()
    expect(stage.viewMode).toBe('world3d')
    expect(wrapper.findComponent(InstituteWorld3D).exists()).toBe(true)

    // The board CTA owns accusation while the dock is absent.
    stage.world3d = false
    stage.setViewMode('board')
    await flushPromises()
    await wrapper.get('[data-testid="board-accusation-submit"]').trigger('click')
    await flushPromises()
    expect(accused).toBe(1)

    wrapper.unmount()
  })

  it('opens the Dossier Lobby without losing active session progress and resumes cleanly', async () => {
    const view = richView('case_001')
    const { wrapper } = await mountGame(view)
    const stage = useStageStore()

    expect(wrapper.findComponent(MurderBoard).exists()).toBe(true)

    await wrapper.get('[data-testid="open-lobby"]').trigger('click')
    await flushPromises()
    expect(stage.lobbyOpen).toBe(true)
    expect(stage.mode).toBe('lobby')
    expect(wrapper.findComponent(MurderBoard).exists()).toBe(false)
    expect(wrapper.get('[data-testid="resume-current-case"]').text()).toContain('停电之夜')
    expect(wrapper.get('[data-testid="resume-case"]').text()).toContain('继续侦查当前案件')

    await wrapper.get('[data-testid="resume-case"]').trigger('click')
    await flushPromises()
    expect(stage.lobbyOpen).toBe(false)
    expect(stage.mode).toBe('scene')
    expect(wrapper.findComponent(MurderBoard).exists()).toBe(true)

    wrapper.unmount()
  })
})
