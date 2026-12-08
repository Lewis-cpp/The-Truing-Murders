import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { ElPopconfirm } from 'element-plus'
import { getVisitorRecords } from '../src/api/client'
import type { CaseSummary, VisitorRecords } from '../src/api/types'
import { caseMetaFor } from '../src/assets/stageManifest'
import StartPanel from '../src/components/game/StartPanel.vue'
import { useGameStore } from '../src/stores/game'
import { useStageStore } from '../src/stores/stage'
import { json, sessionView, stubFetch } from './fixtures'

const CASE_001: CaseSummary = {
  case_id: 'case_001',
  case_version: '4-full',
  title: '停电之夜',
  synopsis: '暴雨夜全楼停电，研究所负责人陆衡死在档案室。',
  difficulty: 4,
  estimated_minutes: 45,
  location: '澄明研究所',
  tags: ['3D现场', 'AI审讯', '密室推理'],
}

const CASE_002: CaseSummary = {
  case_id: 'case_002',
  case_version: '1',
  title: '夜行列车',
  synopsis: '风雪夜行的列车穿过隧道群后，1号软卧包厢突发命案。',
  difficulty: 3,
  estimated_minutes: 30,
  location: 'K79次列车',
  tags: ['2D本格', 'AI审讯', '列车密室'],
}

const SAMPLE_RECORDS: VisitorRecords = {
  solved_count: 1,
  total_finished: 2,
  best_score: '96',
  best_max_score: '100',
  best_rating: 'S',
  records: [
    {
      session_id: 'sess-solved-1',
      case_id: 'case_001',
      title: '停电之夜',
      verdict_category: 'CORRECT',
      score: '96',
      max_score: '100',
      rating: 'S',
      finished_at: '2026-12-05T14:20:00Z',
    },
    {
      session_id: 'sess-partial-2',
      case_id: 'case_002',
      title: '夜行列车',
      verdict_category: 'PARTIALLY_CORRECT',
      score: '65',
      max_score: '100',
      rating: 'B',
      finished_at: '2026-12-06T08:00:00Z',
    },
  ],
}

beforeEach(() => {
  setActivePinia(createPinia())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function mountLobby(cases: CaseSummary[] = [CASE_001, CASE_002]) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const game = useGameStore()
  game.loading = false
  game.cases = cases
  const wrapper = mount(StartPanel, {
    global: { plugins: [pinia] },
    attachTo: document.body,
  })
  return { wrapper, game, stage: useStageStore() }
}

describe('caseMetaFor public metadata', () => {
  it('provides art and public character previews for case_001 and isolates case_002/unknown', () => {
    const meta1 = caseMetaFor('case_001')
    expect(meta1.caseCode).toBe('CASE 001')
    expect(meta1.coverImage).toBe('/art/cover_rainy_institute.webp')
    expect(meta1.mode).toBe('3d')
    expect(meta1.difficulty).toBe(4)
    expect(meta1.estimatedMinutes).toBe(45)
    expect(meta1.location).toBe('澄明研究所')
    expect(meta1.characters).toHaveLength(4)
    expect(meta1.characters[0]).toMatchObject({
      id: 'NPC01',
      name: '沈砚',
      portrait: '/art/npc01_calm.webp',
    })

    const meta2 = caseMetaFor('case_002')
    expect(meta2.caseCode).toBe('CASE 002')
    expect(meta2.coverImage).toBeNull()
    expect(meta2.coverFallback).toContain('var(--tm-')
    expect(meta2.mode).toBe('2d')
    expect(meta2.difficulty).toBe(3)
    expect(meta2.estimatedMinutes).toBe(30)
    expect(meta2.location).toBe('K79次列车')
    expect(meta2.characters).toHaveLength(3)
    expect(meta2.characters.every((c) => c.portrait === null)).toBe(true)

    const unknown = caseMetaFor('case_999')
    expect(unknown.caseCode).toBe('CASE 999')
    expect(unknown.coverImage).toBeNull()
    expect(unknown.mode).toBe('2d')
    expect(unknown.characters).toEqual([])
  })

  it('merges server-provided CaseSummary metadata over defaults and clamps bounds', () => {
    const merged = caseMetaFor('case_001', {
      case_id: 'case_001',
      difficulty: 5,
      estimated_minutes: 60,
      location: '图灵人工智能研究所',
      tags: ['3D现场', '高难密室'],
    })
    expect(merged.difficulty).toBe(5)
    expect(merged.estimatedMinutes).toBe(60)
    expect(merged.location).toBe('图灵人工智能研究所')
    expect(merged.tags).toEqual(['3D现场', '高难密室'])
    expect(merged.coverImage).toBe('/art/cover_rainy_institute.webp')

    const clamped = caseMetaFor({
      case_id: 'case_custom',
      difficulty: 99,
      estimated_minutes: -10,
      location: '  ',
      tags: ['3D现场', '自定义'],
    })
    expect(clamped.difficulty).toBe(5)
    expect(clamped.estimatedMinutes).toBe(30)
    expect(clamped.location).toBe('未知案发现场')
    expect(clamped.mode).toBe('3d')
  })
})

describe('getVisitorRecords client', () => {
  it('fetches visitor career records when endpoint succeeds', async () => {
    const fetchMock = stubFetch({
      'GET /api/v1/visitors/me/records': () => json(200, SAMPLE_RECORDS),
    })
    await expect(getVisitorRecords()).resolves.toEqual(SAMPLE_RECORDS)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/visitors/me/records',
      expect.objectContaining({ credentials: 'same-origin' }),
    )
  })

  it('returns null gracefully on 404 or network failure', async () => {
    stubFetch({
      'GET /api/v1/visitors/me/records': () =>
        json(404, {
          error: { code: 'NOT_FOUND', message: 'not found', details: {}, retryable: false },
        }),
    })
    await expect(getVisitorRecords()).resolves.toBeNull()

    stubFetch({
      'GET /api/v1/visitors/me/records': () => Promise.reject(new TypeError('offline')),
    })
    await expect(getVisitorRecords()).resolves.toBeNull()
  })
})

describe('StartPanel two-column Dark Noir Dossier Lobby', () => {
  it('renders career bar empty state, two-column briefing, and switches selected case into briefing', async () => {
    stubFetch({
      'GET /api/v1/visitors/me/records': () =>
        json(404, {
          error: { code: 'NOT_FOUND', message: 'missing', details: {}, retryable: false },
        }),
    })

    const { wrapper } = mountLobby()
    await flushPromises()

    expect(wrapper.get('[data-testid="career-summary"]').text()).toContain('已破案 0')
    expect(wrapper.findAll('h1')).toHaveLength(1)
    expect(wrapper.get('h1').text()).toBe('悬案卷宗库')

    // Exactly ONE unique start-game CTA on the page (Playwright strict-mode safe)
    expect(wrapper.findAll('[data-testid="start-game"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="start-game"]').text()).toContain('前往案发现场')
    expect(wrapper.get('[data-testid="start-game"]').attributes('data-case-id')).toBe('case_001')

    // Default briefing shows case_001 cover, metadata box, and 4 portrait polaroids
    const briefing = wrapper.get('[data-testid="case-briefing"]')
    expect(briefing.get('.briefing-title').text()).toBe('停电之夜')
    expect(briefing.get('[data-testid="briefing-meta"]').text()).toContain('澄明研究所')
    expect(briefing.get('[data-testid="briefing-meta"]').text()).toContain('45 分钟')
    expect(briefing.findAll('[data-testid^="preview-character-"]')).toHaveLength(4)
    expect(briefing.find('[data-testid="preview-character-NPC01"] img').attributes('src')).toBe(
      '/art/npc01_calm.webp',
    )

    // Clicking case_002 card updates right-hand parchment briefing & silhouette polaroids
    await wrapper.get('[data-testid="case-card-case_002"]').trigger('click')
    expect(wrapper.get('[data-testid="case-card-case_002"]').classes()).toContain('selected')
    expect(briefing.get('.briefing-title').text()).toBe('夜行列车')
    expect(briefing.get('[data-testid="briefing-meta"]').text()).toContain('K79次列车')
    expect(briefing.get('[data-testid="briefing-meta"]').text()).toContain('2D本格')
    expect(briefing.findAll('[data-testid^="preview-character-"]')).toHaveLength(3)
    expect(briefing.find('[data-testid="preview-character-NPC01"] img').exists()).toBe(false)
    expect(briefing.find('[data-testid="silhouette-NPC01"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="start-game"]').attributes('data-case-id')).toBe('case_002')

    wrapper.unmount()
  })

  it('starts the selected case from the briefing primary CTA', async () => {
    let startedCaseId: string | null = null
    stubFetch({
      'GET /api/v1/visitors/me/records': () => json(200, SAMPLE_RECORDS),
      'POST /api/v1/sessions': (init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { case_id: string }
        startedCaseId = body.case_id
        return json(201, { result_state_version: 1, data: sessionView({ case_id: body.case_id }) })
      },
      'GET /api/v1/sessions/current': () => json(200, { current_session_id: null, session: null }),
    })

    const { wrapper } = mountLobby()
    await flushPromises()

    await wrapper.get('[data-testid="case-card-case_002"]').trigger('click')
    await wrapper.get('[data-testid="start-game"]').trigger('click')
    await flushPromises()

    expect(startedCaseId).toBe('case_002')
    wrapper.unmount()
  })

  it('filters cases by mode and difficulty and resets empty filters cleanly', async () => {
    stubFetch({
      'GET /api/v1/visitors/me/records': () =>
        json(200, {
          solved_count: 0,
          total_finished: 0,
          best_score: null,
          best_max_score: null,
          best_rating: null,
          records: [],
        }),
    })

    const { wrapper } = mountLobby()
    await flushPromises()

    // Filter to 2D本格 -> only case_002 remains and auto-selects into briefing
    await wrapper.get('[data-testid="filter-mode-2d"]').trigger('click')
    expect(wrapper.get('[data-testid="filter-mode-2d"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.findAll('.case-card')).toHaveLength(1)
    expect(wrapper.find('[data-testid="case-card-case_002"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="case-briefing"] .briefing-title').text()).toBe('夜行列车')

    // Combine with 困难 (difficulty >= 4) -> empty state with reset button
    await wrapper.get('[data-testid="filter-difficulty-hard"]').trigger('click')
    expect(wrapper.findAll('.case-card')).toHaveLength(0)
    expect(wrapper.find('[data-testid="filter-empty"]').exists()).toBe(true)

    // Reset restores both cases
    await wrapper.get('[data-testid="reset-filters"]').trigger('click')
    expect(wrapper.findAll('.case-card')).toHaveLength(2)
    expect(wrapper.get('[data-testid="filter-mode-all"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-testid="filter-difficulty-all"]').attributes('aria-pressed')).toBe(
      'true',
    )

    wrapper.unmount()
  })

  it('displays populated detective career bar, solved stamp, and career archive tab', async () => {
    stubFetch({
      'GET /api/v1/visitors/me/records': () => json(200, SAMPLE_RECORDS),
    })

    const { wrapper } = mountLobby()
    await flushPromises()

    const careerText = wrapper.get('[data-testid="career-summary"]').text()
    expect(careerText).toContain('已破案 1/2')
    expect(careerText).toContain('最高评级 S')
    expect(careerText).toContain('96分')
    expect(wrapper.get('[data-testid="case-card-case_001"]').text()).toContain('已侦破')
    expect(wrapper.get('[data-testid="briefing-history"]').text()).toContain('S级')

    // Switch to detective archive tab
    await wrapper.get('[data-testid="tab-records"]').trigger('click')
    const panel = wrapper.get('[data-testid="career-records-panel"]')
    expect(panel.text()).toContain('我的侦探档案')
    expect(panel.get('[data-testid="career-record-sess-solved-1"]').text()).toContain('停电之夜')
    expect(panel.get('[data-testid="career-record-sess-partial-2"]').text()).toContain('夜行列车')

    // Return to cases tab
    await wrapper.get('[data-testid="back-to-cases"]').trigger('click')
    expect(wrapper.find('[data-testid="case-briefing"]').exists()).toBe(true)

    wrapper.unmount()
  })

  it('preserves ElPopconfirm save-replacement contract when an unsupported save exists', async () => {
    let postedBody: Record<string, unknown> | null = null
    stubFetch({
      'GET /api/v1/visitors/me/records': () =>
        json(200, {
          solved_count: 0,
          total_finished: 0,
          best_score: null,
          best_max_score: null,
          best_rating: null,
          records: [],
        }),
      'POST /api/v1/sessions': (init) => {
        postedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        return json(201, { result_state_version: 1, data: sessionView() })
      },
      'GET /api/v1/sessions/current': () => json(200, { current_session_id: null, session: null }),
    })

    const { wrapper, game } = mountLobby([CASE_001])
    game.unsupported = { session_id: 'legacy-save', state_version: 7 }
    await flushPromises()

    const cta = wrapper.get('[data-testid="start-game"]')
    expect(cta.text()).toBe('开始新的一局')

    // Clicking button alone does not start without Popconfirm confirmation
    await cta.trigger('click')
    await flushPromises()
    expect(postedBody).toBeNull()

    wrapper.findComponent(ElPopconfirm).vm.$emit('confirm')
    await flushPromises()
    expect(postedBody).toEqual({
      case_id: 'case_001',
      case_version: '4-full',
      replaces_session_id: 'legacy-save',
      confirm_restart: true,
    })

    wrapper.unmount()
  })

  it('degrades cleanly on portrait/cover image errors and opens settings modal', async () => {
    stubFetch({
      'GET /api/v1/visitors/me/records': () =>
        json(200, {
          solved_count: 0,
          total_finished: 0,
          best_score: null,
          best_max_score: null,
          best_rating: null,
          records: [],
        }),
    })

    const { wrapper, stage } = mountLobby([CASE_001])
    await flushPromises()

    const bannerImg = wrapper.get('.briefing-banner-img')
    await bannerImg.trigger('error')
    expect(wrapper.find('.briefing-banner-img').exists()).toBe(false)

    const portraitImg = wrapper.get('[data-testid="preview-character-NPC01"] img')
    await portraitImg.trigger('error')
    expect(wrapper.find('[data-testid="preview-character-NPC01"] img').exists()).toBe(false)
    expect(wrapper.find('[data-testid="silhouette-NPC01"]').exists()).toBe(true)

    await wrapper.get('[data-testid="open-settings"]').trigger('click')
    expect(stage.settingsOpen).toBe(true)

    wrapper.unmount()
  })

  it('obeys design-token, reduced-motion, and accessible button-name guardrails in StartPanel.vue', async () => {
    const source = readFileSync(join(__dirname, '../src/components/game/StartPanel.vue'), 'utf-8')
    expect(source).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(source).not.toMatch(/var\(--tm-[a-z-]+\s*,/)
    for (const match of source.matchAll(/transition\s*:([^;]+);/g)) {
      expect(match[1], match[0]).toContain('var(--tm-motion-duration)')
      expect(match[1], match[0]).not.toMatch(/\b\d+(?:\.\d+)?m?s\b/)
    }

    stubFetch({
      'GET /api/v1/visitors/me/records': () => json(200, SAMPLE_RECORDS),
    })
    const { wrapper } = mountLobby()
    await flushPromises()

    for (const button of wrapper.findAll('button')) {
      const name = button.text().trim() || button.attributes('aria-label') || ''
      expect(name.length, button.html()).toBeGreaterThan(0)
    }

    // Regression checks for axe-core color-contrast & aria-prohibited-attr fixes (#38)
    expect(wrapper.get('[data-testid="start-game"]').classes()).toContain('el-button--danger')
    expect(wrapper.get('.stars-group').attributes('role')).toBe('img')
    expect(wrapper.get('.briefing-stars').attributes('aria-label')).toBeUndefined()
    expect(wrapper.get('.briefing-stars .sr-only').text()).toContain('4 / 5 星')

    wrapper.unmount()
  })
})
