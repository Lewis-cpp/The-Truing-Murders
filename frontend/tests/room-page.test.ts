import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import GameView from '../src/views/GameView.vue'
import { useGameStore } from '../src/stores/game'
import { useStageStore } from '../src/stores/stage'
import type { SessionView } from '../src/api/types'
import { caseSummary, continueSavedCase, evidence, json, sessionView, stubFetch } from './fixtures'

function roomView(): SessionView {
  const view = sessionView({ phase: 'INVESTIGATION', state_version: 5 })
  view.scenes = [
    {
      scene_id: 'S01',
      name: '档案室',
      description: '桌面散着纸页，一枚铜锁纸留在地毯上。',
      visited: true,
      actions: [
        {
          action_id: 'A01',
          label: '查看备用门禁终端',
          completed: true,
          enabled: false,
          disabled_reason: null,
        },
        {
          action_id: 'A02',
          label: '检查桌边与现场检验袋',
          completed: false,
          enabled: true,
          disabled_reason: null,
        },
        {
          action_id: 'A03',
          label: '核对封存卷宗',
          completed: false,
          enabled: false,
          disabled_reason: '需先完成「检查桌边与现场检验袋」',
        },
        {
          action_id: 'A04',
          label: '查看侧门与窗户',
          completed: false,
          enabled: true,
          disabled_reason: null,
        },
      ],
    },
    {
      scene_id: 'S02',
      name: '数据间',
      description: '服务器仍在低声运转。',
      visited: true,
      actions: [
        {
          action_id: 'A05',
          label: '检查机柜日志',
          completed: false,
          enabled: true,
          disabled_reason: null,
        },
      ],
    },
  ]
  view.evidence = [
    evidence({
      evidence_id: 'E03',
      name: '审计移交联',
      source: { kind: 'SCENE', id: 'S01', label: '档案柜' },
    }),
  ]
  return view
}

async function openRoom(prepare?: (view: SessionView) => void) {
  localStorage.clear()
  setActivePinia(createPinia())
  const view = roomView()
  prepare?.(view)
  stubFetch({
    'POST /api/v1/visitors': () => json(201, { current_session_id: view.session.session_id }),
    'GET /api/v1/cases': () => json(200, { items: [caseSummary] }),
    'GET /api/v1/sessions/current': () =>
      json(200, { current_session_id: view.session.session_id, session: view }),
  })
  const wrapper = mount(GameView, { attachTo: document.body })
  await flushPromises()
  await continueSavedCase(wrapper)
  const stage = useStageStore()
  stage.actionEvidence = { A01: ['E03'] }
  stage.openRoom('S01')
  await flushPromises()
  return wrapper
}

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => vi.unstubAllGlobals())

describe('房间勘查页', () => {
  it('用场景图铺满页面，并给出进度、热点与清单', async () => {
    const wrapper = await openRoom()
    expect(wrapper.find('[data-testid="room-backdrop"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="room-art"]').attributes('src')).toContain(
      'scene_s01_archive.webp',
    )
    expect(wrapper.get('[data-testid="room-backdrop"]').text()).toContain('档案室')
    expect(wrapper.get('[data-testid="room-page-progress"]').text()).toBe('1 / 4')
    expect(wrapper.findAll('[data-testid^="room-pin-"]')).toHaveLength(4)
    expect(wrapper.findAll('[data-testid^="room-card-"]')).toHaveLength(4)
    wrapper.unmount()
  })

  it('标出下一个该查的动作，锁定项给出原因', async () => {
    const wrapper = await openRoom()
    expect(wrapper.get('[data-testid="room-pin-A01"]').attributes('data-state')).toBe('done')
    expect(wrapper.get('[data-testid="room-pin-A02"]').attributes('data-state')).toBe('next')
    expect(wrapper.get('[data-testid="room-pin-A03"]').attributes('data-state')).toBe('lock')
    expect(wrapper.get('[data-testid="room-pin-A04"]').attributes('data-state')).toBe('wait')
    expect(wrapper.get('[data-testid="room-card-A03"]').text()).toContain(
      '需先完成「检查桌边与现场检验袋」',
    )
    wrapper.unmount()
  })

  it('点热点与点清单走同一个勘验入口', async () => {
    const wrapper = await openRoom()
    await wrapper.get('[data-testid="room-pin-A02"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="inspect-complete"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('已勘查的动作显示它实际产出的证据', async () => {
    const wrapper = await openRoom()
    expect(wrapper.get('[data-testid="room-card-A01"]').text()).toContain('E03')
    expect(wrapper.get('[data-testid="room-card-A01"]').text()).toContain('审计移交联')
    wrapper.unmount()
  })

  it('已勘查的行可以点击复查，复查弹窗不再提供重复勘查', async () => {
    const wrapper = await openRoom()
    const doneRow = wrapper.get('[data-testid="room-card-A01"] button')
    expect(doneRow.attributes('disabled')).toBeUndefined()
    await doneRow.trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="inspect-overlay"]').text()).toContain('审计移交联')
    expect(wrapper.find('[data-testid="inspect-complete"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('缺少画作或校准坐标时不画热点，只保留清单', async () => {
    const wrapper = await openRoom((view) => {
      view.session.case_id = 'case_002'
    })
    expect(wrapper.find('[data-testid="room-art"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid^="room-pin-"]')).toHaveLength(0)
    expect(wrapper.findAll('[data-testid^="room-card-"]')).toHaveLength(4)
    wrapper.unmount()
  })

  it('房间页里新增证据不再弹右下战报，避免遮挡勘查抽屉', async () => {
    const wrapper = await openRoom()
    const game = useGameStore()
    const extra = evidence({ evidence_id: 'E09', name: '备用电源记录' })
    game.view = { ...game.view!, evidence: [...game.view!.evidence, extra] }
    await flushPromises()
    expect(wrapper.find('.callouts').exists()).toBe(false)
    wrapper.unmount()
  })

  it('上一间 / 下一间直接在房间里切换', async () => {
    const wrapper = await openRoom()
    await wrapper.get('[data-testid="next-room"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="room-page-title"]').text()).toContain('数据间')
    await wrapper.get('[data-testid="prev-room"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="room-page-title"]').text()).toContain('档案室')
    wrapper.unmount()
  })

  it('Esc 退回案情板', async () => {
    const wrapper = await openRoom()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    // 页面收到 Esc 不一定在 window 上，这里直接触发页面自身的 keydown
    if (wrapper.find('[data-testid="room-backdrop"]').exists()) {
      await wrapper.get('[data-testid="room-backdrop"]').trigger('keydown', { key: 'Escape' })
      await flushPromises()
    }
    expect(wrapper.find('[data-testid="room-backdrop"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
