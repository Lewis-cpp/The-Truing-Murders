import { describe, expect, it } from 'vitest'
import { hotspotSlots } from '../src/composables/roomHotspots'

describe('房间热点排布', () => {
  it('每个动作拿到一个热点，位置互不重复', () => {
    const slots = hotspotSlots(4)
    expect(slots).toHaveLength(4)
    expect(new Set(slots.map((slot) => `${slot.x},${slot.y}`)).size).toBe(4)
  })

  it('没有动作时没有热点', () => {
    expect(hotspotSlots(0)).toEqual([])
  })

  it('动作多于预设槽位时循环复用，不产生空位', () => {
    expect(hotspotSlots(9)).toHaveLength(9)
    expect(hotspotSlots(9)[8]).toEqual(hotspotSlots(1)[0])
  })
})
