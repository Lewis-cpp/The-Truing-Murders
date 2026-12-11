// v3.0 exploration shell: the no-WebGL fallback, the minimal HUD, prop inspections that
// only show what the backend returned, the evidence hotbar and the exploration hotkeys.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import GameView from '../src/views/GameView.vue'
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

async function mountWith(view = sessionView(), extra: Record<string, () => Response> = {}) {
  let current = view
  const routes = {
    'POST /api/v1/visitors': () => json(201, { current_session_id: current.session.session_id }),
    'GET /api/v1/cases': () => json(200, { items: [caseSummary] }),
    'GET /api/v1/sessions/current': () =>
      json(200, { current_session_id: current.session.session_id, session: current }),
    ...extra,
  }
  const fetchMock = stubFetch(routes)
  const wrapper = mount(GameView, { attachTo: document.body })
  await flushPromises()
  await continueSavedCase(wrapper)
  return { wrapper, fetchMock, setView: (next: typeof view) => (current = next) }
}

describe('exploration shell', () => {
  it('opens the backpack with B even on the floorplan and closes it with B', async () => {
    const { wrapper } = await mountWith()
    const stage = useStageStore()
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB' }))
    await flushPromises()
    expect(stage.dossier).toBe('evidence')
    expect(wrapper.get('#dossier').isVisible()).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB' }))
    await flushPromises()
    expect(wrapper.find('#dossier').exists()).toBe(false)
    await wrapper.get('[data-testid="open-settings"]').trigger('click')
    expect(wrapper.get('[data-testid="settings-modal"]').text()).toContain('再按 B 或 Esc 收起')
    wrapper.unmount()
  })
  it('falls back to the in-flow floorplan and 2D map without WebGL', async () => {
    const { wrapper } = await mountWith()
    expect(wrapper.find('canvas.world3d').exists()).toBe(false)
    expect(wrapper.find('.backdrop').exists()).toBe(true)
    const plan = wrapper.get('#floorplan')
    expect(plan.isVisible()).toBe(true)
    expect(plan.classes()).toContain('inline')
    // The blueprint stays available in 2D; tapping a room opens its window with the survey.
    expect(plan.find('.blueprint').exists()).toBe(true)
    expect(plan.find('.you').exists()).toBe(false)
    await plan.get('[data-testid="room-S01"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="room-backdrop"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="action-A01"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="open-floorplan"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps the HUD to system icons while the board sections own case tools', async () => {
    const { wrapper } = await mountWith()
    const icons = wrapper.get('.hud-icons').findAll('button')
    expect(icons.map((b) => b.attributes('aria-label'))).toEqual(['设置'])
    const status = wrapper.get('.status')
    expect(status.text()).toContain('档案室')
    expect(status.text()).toContain('勘查 0/1')
    expect(status.find('[data-testid="phase"]').text()).toBe('调查')
    // On the 2D board the tools live in sections, not the dock or the status capsule.
    expect(wrapper.find('[data-testid="open-accusation"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="action-dock"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="board-accusation"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('keeps one accusation entry in interrogation, where the dock is hidden', async () => {
    const view = sessionView()
    view.npcs = [npc()]
    const { wrapper } = await mountWith(view)
    const game = useGameStore()
    const stage = useStageStore()
    expect(stage.mode).toBe('scene')

    game.view!.session.phase = 'INTERROGATION'
    game.view!.session.active_npc_id = 'NPC01'
    game.view!.npcs[0].is_active = true
    await flushPromises()

    expect(wrapper.find('[data-testid="action-dock"]').exists()).toBe(false)
    const entries = wrapper.findAll('[data-testid="open-accusation"]')
    expect(entries).toHaveLength(1)
    expect(entries[0].text()).toBe('发起指控')
    wrapper.unmount()
  })

  it('walks a device inspection to one investigation and shows the returned record', async () => {
    const view = sessionView()
    const after = sessionView({ state_version: 2 })
    after.scenes[0].actions[0].completed = true
    after.evidence = [
      evidence({ evidence_id: 'E01', name: '门禁记录', content: '后端返回的正文。' }),
    ]
    let posts = 0
    const { wrapper, setView } = await mountWith(view, {
      [`POST /api/v1/sessions/${view.session.session_id}/scenes/S01/investigations`]: () => {
        posts += 1
        setView(after)
        return json(201, { result_state_version: 2, data: { outcome: { summary: '获得 E01' } } })
      },
    })
    const stage = useStageStore()
    stage.inspect = { actionId: 'A01', review: false }
    await flushPromises()
    const overlay = wrapper.get('[data-testid="inspect-overlay"]')
    expect(overlay.attributes('data-kind')).toBe('device')
    expect(overlay.text()).toContain('查看备用门禁终端')
    // Steps go in order; the first click does not hit the server yet.
    expect(wrapper.get('[data-testid="inspect-step-1"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="inspect-step-0"]').trigger('click')
    expect(posts).toBe(0)
    await wrapper.get('[data-testid="inspect-step-1"]').trigger('click')
    await flushPromises()
    expect(posts).toBe(1)
    expect(wrapper.get('[data-testid="inspect-overlay"]').text()).toContain('后端返回的正文。')
    expect(stage.actionEvidence).toEqual({ A01: ['E01'] })
    // Inspection results stay in the drawer: no page alert and no toast over it.
    expect(wrapper.find('.feedback .el-alert').exists()).toBe(false)
    expect(wrapper.find('.callouts').exists()).toBe(false)
    // Finishing removes the step buttons; focus stays in the dialog and Esc still closes it.
    expect(document.activeElement).toBe(wrapper.get('[data-testid="inspect-overlay"]').element)
    document.body.focus()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(wrapper.find('[data-testid="inspect-overlay"]').exists()).toBe(false)
    expect(wrapper.find('.feedback .el-alert').exists()).toBe(false)

    // Reopening a done prop shows the same card and offers no second request.
    stage.inspect = { actionId: 'A01', review: true }
    await flushPromises()
    expect(wrapper.find('[data-testid="inspect-complete"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="inspect-overlay"]').text()).toContain('门禁记录')
    wrapper.unmount()
  })

  it('opens the physical bench for paper props and completes directly when asked', async () => {
    const view = sessionView()
    view.scenes[0].actions[0] = {
      ...view.scenes[0].actions[0],
      action_id: 'A02',
      label: '检查桌面',
    }
    let posts = 0
    const { wrapper } = await mountWith(view, {
      [`POST /api/v1/sessions/${view.session.session_id}/scenes/S01/investigations`]: () => {
        posts += 1
        return json(201, { result_state_version: 2, data: {} })
      },
    })
    useStageStore().inspect = { actionId: 'A02', review: false }
    await flushPromises()
    expect(wrapper.get('[data-testid="inspect-overlay"]').attributes('data-kind')).toBe('physical')
    await wrapper.get('[data-testid="inspect-complete"]').trigger('click')
    await flushPromises()
    expect(posts).toBe(1)
    wrapper.unmount()
  })

  it('keeps the board top bar to settings and status, without an evidence hotbar', async () => {
    const view = sessionView()
    view.evidence = [evidence()]
    const { wrapper } = await mountWith(view)
    expect(wrapper.find('[data-testid="hotbar-E03"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="open-settings"]').exists()).toBe(true)
    expect(wrapper.get('.status').text()).toContain('存档版本')
    wrapper.unmount()
  })

  it('keeps settings and status in the page flow above the board', async () => {
    const { wrapper } = await mountWith()
    const hud = wrapper.get('.explore-hud.is-docked')
    expect(hud.find('[data-testid="open-settings"]').exists()).toBe(true)
    expect(hud.get('.status').text()).toContain('档案室')
    // No dedicated scroll container: the top bar and the board share the page scroll.
    expect(wrapper.find('.board-scroll').exists()).toBe(false)
    expect(hud.element.nextElementSibling?.classList.contains('board-workspace')).toBe(true)
    wrapper.unmount()
  })

  it('reviews collected evidence from the 3D hotbar', async () => {
    const view = sessionView()
    view.evidence = [evidence()]
    const { wrapper } = await mountWith(view)
    const stage = useStageStore()
    stage.world3d = true
    await flushPromises()
    await wrapper.get('[data-testid="hotbar-E03"]').trigger('click')
    await flushPromises()
    const peek = wrapper.get('[data-testid="evidence-peek"]')
    expect(peek.text()).toContain('移交联')
    expect(document.activeElement).toBe(peek.element)
    await peek.trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[data-testid="evidence-peek"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('answers the exploration hotkeys only on the 3D floor', async () => {
    const view = sessionView()
    view.evidence = [evidence()]
    view.npcs = [npc()]
    const { wrapper } = await mountWith(view)
    const stage = useStageStore()
    const press = (code: string) => window.dispatchEvent(new KeyboardEvent('keydown', { code }))

    press('KeyM')
    expect(stage.floorplanOpen).toBe(false)

    stage.world3d = true
    await flushPromises()
    press('KeyM')
    await flushPromises()
    expect(stage.floorplanOpen).toBe(true)
    expect(wrapper.get('#floorplan').isVisible()).toBe(true)
    press('Escape')
    expect(stage.floorplanOpen).toBe(false)

    const torch = stage.explore.flashlight
    press('KeyT')
    expect(stage.explore.flashlight).toBe(!torch)
    press('Digit1')
    expect(stage.peekEvidenceId).toBe('E03')
    stage.peekEvidenceId = null
    // From the 3D view Tab opens the dossier; with a control focused it just moves focus.
    const settings = wrapper.get('[data-testid="open-settings"]').element as HTMLElement
    settings.focus()
    press('Tab')
    expect(stage.dossier).toBeNull()
    settings.blur()
    press('Tab')
    expect(stage.dossier).toBe('evidence')
    await flushPromises()
    // Closing hands focus to the HUD button, so the next Tab walks on through the HUD.
    stage.dossier = null
    await flushPromises()
    expect(document.activeElement).toBe(wrapper.get('[data-testid="dock-evidence"]').element)
    stage.pointerLocked = true
    press('Tab')
    expect(stage.dossier).toBe('evidence')
    wrapper.unmount()
  })

  it('teleports from a scene tab without collapsing the floorplan', async () => {
    const { wrapper } = await mountWith()
    const stage = useStageStore()
    stage.world3d = true
    stage.floorplanOpen = true
    await flushPromises()

    await wrapper.get('[data-testid="scene-tab-S01"]').trigger('click')
    await flushPromises()

    expect(stage.teleportTo?.sceneId).toBe('S01')
    expect(stage.floorplanOpen).toBe(true)
    expect(wrapper.get('#floorplan').isVisible()).toBe(true)
    wrapper.unmount()
  })

  it('makes every blueprint room a reachable teleport target from the start', async () => {
    const { wrapper } = await mountWith()
    const stage = useStageStore()
    stage.world3d = true
    stage.floorplanOpen = true
    await flushPromises()

    // Only S01 is open in the backend view, but all four rooms are reachable.
    const room = wrapper.get('[data-testid="room-S03"]')
    expect(room.attributes('role')).toBe('button')
    expect(room.attributes('tabindex')).toBe('0')
    expect(room.attributes('data-open')).toBeDefined()
    expect(room.element.parentElement?.textContent?.trim()).toBe('数据间')

    await room.trigger('keydown', { key: 'Enter' })
    expect(stage.teleportTo?.sceneId).toBe('S03')
    expect(stage.floorplanOpen).toBe(true)

    await wrapper.get('[data-testid="room-S04"]').trigger('keydown', { key: ' ' })
    expect(stage.teleportTo?.sceneId).toBe('S04')

    await wrapper.get('[data-testid="room-S02"]').trigger('click')
    expect(stage.teleportTo?.sceneId).toBe('S02')
    expect(stage.floorplanOpen).toBe(true)
    wrapper.unmount()
  })

  it('prompts for doors, people and locked props from game state', async () => {
    const view = sessionView()
    view.npcs = [npc({ display_state: 'NERVOUS' })]
    view.scenes[0].actions.push({
      action_id: 'A03',
      label: '核对封存卷宗',
      completed: false,
      enabled: false,
      disabled_reason: '核对条件尚不齐全。',
    })
    const { wrapper } = await mountWith(view)
    const stage = useStageStore()
    stage.world3d = true
    const prompt = async (target: string) => {
      stage.target = target
      await flushPromises()
      return wrapper.find('.prompt').text()
    }
    expect(await prompt('door:S02')).toBe('🔒 资料室门禁已锁 · 需在现场获取前置线索')
    expect(await prompt('door:S01')).toBe('[E] 推开档案室门')
    stage.openDoors = ['S01']
    expect(await prompt('door:S01')).toBe('[E] 关上档案室门')
    expect(await prompt('npc:NPC01')).toBe('[E] 询问 甲 · 状态：紧张')
    expect(await prompt('prop:A01')).toBe('[E] 查看备用门禁终端')
    expect(await prompt('prop:A03')).toBe('🔒 核对封存卷宗 · 核对条件尚不齐全。')
    expect(wrapper.get('.crosshair').attributes('data-tone')).toBe('blocked')
    wrapper.unmount()
  })

  it('opens the inspection shell from the survey list on the 3D floor', async () => {
    const view = sessionView()
    let posts = 0
    const { wrapper } = await mountWith(view, {
      [`POST /api/v1/sessions/${view.session.session_id}/scenes/S01/investigations`]: () => {
        posts += 1
        return json(201, { result_state_version: 2, data: {} })
      },
    })
    const stage = useStageStore()
    stage.world3d = true
    stage.floorplanOpen = true
    await flushPromises()
    await wrapper.get('[data-testid="action-A01"]').trigger('click')
    await flushPromises()
    expect(posts).toBe(0)
    expect(stage.inspect).toEqual({ actionId: 'A01', review: false })
    await wrapper.get('[data-testid="inspect-complete"]').trigger('click')
    await flushPromises()
    expect(posts).toBe(1)
    wrapper.unmount()
  })

  it('remembers picture and mouse settings', async () => {
    const { wrapper } = await mountWith()
    await wrapper.get('[data-testid="open-settings"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="settings-quality-performance"]').setValue(true)
    await wrapper.get('[data-testid="settings-sensitivity"]').setValue('150')
    await wrapper.get('[data-testid="settings-sensitivity"]').trigger('input')
    await flushPromises()
    const saved = JSON.parse(localStorage.getItem('tm-explore-settings') ?? '{}')
    expect(saved).toMatchObject({ quality: 'performance', sensitivity: 1.5 })
    wrapper.unmount()
  })
})
