// v2.0 week 1: the single stage, the HUD room switch and the dossier drawer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import GameView from '../src/views/GameView.vue'
import { backdropSpecFor, endingArtFor } from '../src/assets/stageManifest'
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
afterEach(() => vi.unstubAllGlobals())

function twoRooms() {
  const view = sessionView()
  view.scenes.push({
    scene_id: 'S02',
    name: '资料室',
    description: '借阅柜台。',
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
  view.npcs = [npc()]
  return view
}

async function mountView() {
  const view = twoRooms()
  stubFetch({
    'POST /api/v1/visitors': () => json(201, { current_session_id: view.session.session_id }),
    'GET /api/v1/cases': () => json(200, { items: [caseSummary] }),
    'GET /api/v1/sessions/current': () =>
      json(200, { current_session_id: view.session.session_id, session: view }),
  })
  const wrapper = mount(GameView, { attachTo: document.body })
  await flushPromises()
  await continueSavedCase(wrapper)
  return wrapper
}

describe('single stage', () => {
  it('opens one room window at a time from the map', async () => {
    const wrapper = await mountView()
    expect(wrapper.get('[data-testid="room-S01"]').attributes('data-here')).toBeDefined()

    await wrapper.get('[data-testid="room-S02"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="room-backdrop"]').exists()).toBe(true)
    // 房间页一次只演一间：标题换成新房间，旧房间的动作不再挂载。
    expect(wrapper.get('[data-testid="room-page-title"]').text()).toContain('资料室')
    expect(wrapper.find('[data-testid="room-card-A05"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="room-card-A01"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps the map open when the player teleports', () => {
    const stage = useStageStore()
    stage.world3d = true
    stage.floorplanOpen = true

    stage.requestTeleport('S02')

    expect(stage.teleportTo).toEqual({ sceneId: 'S02', n: 1 })
    expect(stage.floorplanOpen).toBe(true)
  })

  it('marks done actions and ties a lock reason to its button', async () => {
    const view = twoRooms()
    view.scenes[0].actions[0].completed = true
    view.scenes[1].actions[0] = {
      ...view.scenes[1].actions[0],
      enabled: false,
      disabled_reason: '需要先取得钥匙。',
    }
    stubFetch({
      'POST /api/v1/visitors': () => json(201, { current_session_id: view.session.session_id }),
      'GET /api/v1/cases': () => json(200, { items: [caseSummary] }),
      'GET /api/v1/sessions/current': () =>
        json(200, { current_session_id: view.session.session_id, session: view }),
    })
    const wrapper = mount(GameView, { attachTo: document.body })
    await flushPromises()
    await continueSavedCase(wrapper)

    await wrapper.get('[data-testid="room-S01"]').trigger('click')
    await flushPromises()
    const room = wrapper.get('[data-testid="scene-S01"]')
    const total = view.scenes[0].actions.length
    expect(wrapper.get('[data-testid="room-page-progress"]').text()).toContain(`1 / ${total}`)
    expect(room.text()).toContain('已勘查')

    await wrapper.get('[data-testid="close-room"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="room-S02"]').trigger('click')
    await flushPromises()
    const locked = wrapper.get('[data-testid="action-A05"]')
    expect(locked.attributes('disabled')).toBeDefined()
    expect(wrapper.get(`#${locked.attributes('aria-describedby')}`).text()).toBe('需要先取得钥匙。')
    wrapper.unmount()
  })

  it('opens the dossier, closes it with Esc and returns focus to the trigger', async () => {
    const wrapper = await mountView()
    const stage = useStageStore()
    // The dossier drawer belongs to the 3D dock; the 2D board keeps its tools inline.
    stage.world3d = true
    await flushPromises()
    const dossier = wrapper.get('#dossier')
    const trigger = wrapper.get('[data-testid="dock-evidence"]')
    expect(dossier.isVisible()).toBe(false)

    ;(trigger.element as HTMLElement).focus()
    await trigger.trigger('click')
    await flushPromises()
    expect(dossier.isVisible()).toBe(true)
    expect(trigger.attributes('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(dossier.element)

    await dossier.trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(dossier.isVisible()).toBe(false)
    expect(document.activeElement).toBe(trigger.element)
    wrapper.unmount()
  })

  it('hands the stage to the interrogation and closes the dossier', async () => {
    const wrapper = await mountView()
    const stage = useStageStore()
    // The dossier drawer belongs to the 3D dock surface.
    stage.world3d = true
    await flushPromises()
    await wrapper.get('[data-testid="dock-evidence"]').trigger('click')
    await wrapper.get('[data-testid="dossier-suspects"]').trigger('click')
    expect(wrapper.get('[data-testid="talk-NPC01"]').isVisible()).toBe(true)

    const game = useGameStore()
    game.view!.session.phase = 'INTERROGATION'
    game.view!.session.active_npc_id = 'NPC01'
    game.view!.npcs[0].is_active = true
    await flushPromises()
    // 审讯接管舞台后，底部卷宗抽屉整个让位给右侧卷宗窄条。
    expect(wrapper.find('#dossier').exists()).toBe(false)
    expect(wrapper.find('[data-testid="interrogation-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="scene-list"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('layers stage art over gradient fallbacks and falls back cleanly on image error', async () => {
    expect(backdropSpecFor('case_001', 'cover').image).toBe('/art/cover_rainy_institute.webp')
    expect(backdropSpecFor('case_002', 'cover').image).toBe('/art/cover_rainy_institute.webp')
    expect(backdropSpecFor(null, 'cover').image).toBe('/art/cover_rainy_institute.webp')
    expect(backdropSpecFor('case_001', 'S01').image).toBe('/art/scene_s01_archive.webp')
    expect(backdropSpecFor('case_001', 'S02').image).toBe('/art/scene_s02_reference.webp')
    expect(backdropSpecFor('case_001', 'S03').image).toBe('/art/scene_s03_datacenter.webp')
    expect(backdropSpecFor('case_001', 'S04').image).toBe('/art/scene_s04_power.webp')
    expect(backdropSpecFor('case_001', 'interrogation').image).toBe('/art/scene_interrogation.webp')
    expect(backdropSpecFor('case_001', 'UNKNOWN').image).toBe('/art/cover_rainy_institute.webp')
    expect(backdropSpecFor('case_001', 'S02').fallback).toContain('gradient')

    const unknownCaseBackdrop = backdropSpecFor('case_002', 'CAR_01')
    expect(unknownCaseBackdrop.image).toBeUndefined()
    expect(unknownCaseBackdrop.fallback).toContain('gradient')
    expect(backdropSpecFor('case_002', 'interrogation').image).toBeUndefined()

    expect(endingArtFor('case_001', 'CORRECT')).toBe('/art/ending_correct.webp')
    expect(endingArtFor('case_001', 'PARTIALLY_CORRECT')).toBe('/art/ending_partial.webp')
    expect(endingArtFor('case_001', 'INCORRECT')).toBe('/art/ending_incorrect.webp')
    expect(endingArtFor('case_001', 'UNKNOWN')).toBeNull()
    expect(endingArtFor('case_002', 'CORRECT')).toBeNull()
    expect(endingArtFor(null, 'CORRECT')).toBeNull()

    const wrapper = await mountView()
    expect(wrapper.find('.backdrop canvas.fx-canvas').exists()).toBe(true)
    expect(wrapper.get('.backdrop img.art').attributes('src')).toBe('/art/scene_s01_archive.webp')

    await wrapper.get('[data-testid="room-S02"]').trigger('click')
    expect(wrapper.get('.backdrop img.art').attributes('src')).toBe('/art/scene_s02_reference.webp')

    const game = useGameStore()
    game.view!.session.phase = 'INTERROGATION'
    game.view!.session.active_npc_id = 'NPC01'
    game.view!.npcs[0].is_active = true
    await flushPromises()

    const backdropImg = wrapper.get('.backdrop img.art')
    expect(backdropImg.attributes('src')).toBe('/art/scene_interrogation.webp')
    // 立绘只在 2D 勘查里演，3D 现场让位给场景。
    const stage = useStageStore()
    stage.viewMode = 'board'
    await flushPromises()
    const portraitImg = wrapper.get('[data-testid="sprite"] img')
    expect(portraitImg.attributes('src')).toBe('/art/npc01_calm.webp')

    await backdropImg.trigger('error')
    await portraitImg.trigger('error')
    expect(wrapper.find('.backdrop img.art').exists()).toBe(false)
    expect(wrapper.find('[data-testid="sprite"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('plays the 1-act prologue once per new session, opens settings, and announces dramatic callouts', async () => {
    const fresh = sessionView({ state_version: 1 })
    fresh.intro_text = '雨夜停电。请查明真相。'
    let currentSession: ReturnType<typeof sessionView> | null = null
    stubFetch({
      'POST /api/v1/visitors': () => json(201, { current_session_id: null }),
      'GET /api/v1/cases': () => json(200, { items: [caseSummary] }),
      'GET /api/v1/sessions/current': () =>
        json(200, {
          current_session_id: currentSession?.session.session_id ?? null,
          session: currentSession,
        }),
      'POST /api/v1/sessions': () => {
        currentSession = fresh
        return json(201, {
          request_id: 'r1',
          session_id: fresh.session.session_id,
          business_status: 'COMMITTED',
          state_changed: true,
          state_version_before: 0,
          result_state_version: 1,
          phase_after: 'INVESTIGATION',
          saved_at: '2026-10-12T00:00:00Z',
          data: fresh,
          conversation: null,
        })
      },
    })
    const wrapper = mount(GameView, { attachTo: document.body })
    await flushPromises()

    await wrapper.get('[data-testid="start-game"]').trigger('click')
    await flushPromises()

    const prologue = wrapper.get('[data-testid="prologue-overlay"]')
    expect(prologue.text()).toContain('雨夜停电')
    await wrapper.get('[data-testid="prologue-next"]').trigger('click')
    expect(wrapper.get('[data-testid="prologue-next"]').text()).toBe('进入现场')
    await wrapper.get('[data-testid="prologue-next"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="prologue-overlay"]').exists()).toBe(false)

    // Seen state persists per session id so it will not reopen automatically.
    const stage = useStageStore()
    stage.openPrologueIfUnseen(fresh.session.session_id)
    await flushPromises()
    expect(wrapper.find('[data-testid="prologue-overlay"]').exists()).toBe(false)

    // Settings modal opens from HUD, toggles mute/ambient, and closes on Esc.
    await wrapper.get('[data-testid="open-settings"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="settings-modal"]').isVisible()).toBe(true)
    await wrapper.get('[data-testid="settings-mute"]').setValue(true)
    await wrapper.get('[data-testid="settings-ambient"]').setValue(false)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(wrapper.find('[data-testid="settings-modal"]').exists()).toBe(false)

    // Dramatic callout renders when a new evidence item enters the bag.
    const game = useGameStore()
    game.view = { ...game.view!, evidence: [evidence()] }
    await flushPromises()
    expect(wrapper.get('.callouts').text()).toContain('新证物入卷')
    expect(wrapper.get('.callouts').text()).toContain('E03')
    wrapper.unmount()
  })
})
