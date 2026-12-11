import { describe, expect, it } from 'vitest'
import { hotspotFor, mapHotspot } from '../src/assets/sceneHotspots'

describe('场景热点坐标', () => {
  it('按案件、场景和动作取出校准坐标', () => {
    expect(hotspotFor('case_001', 'S01', 'A01')).toEqual({ x: 88, y: 50.5 })
    expect(hotspotFor('case_002', 'CAR_01', 'A01')).toBeUndefined()
    expect(hotspotFor(null, 'S01', 'A01')).toBeUndefined()
  })

  it('把图像百分比映射到 cover 裁切后的容器百分比', () => {
    // 16:9 图片放进更宽的盒子：上下裁切，中心点不动。
    const centered = mapHotspot(
      { x: 50, y: 50 },
      { width: 1600, height: 900 },
      { width: 1600, height: 600 },
    )
    expect(centered.x).toBeCloseTo(50, 5)
    expect(centered.y).toBeCloseTo(50, 5)

    // 盒子比图片更高：左右裁切，靠近边缘的点向内移动。
    const cropped = mapHotspot(
      { x: 30, y: 50 },
      { width: 1600, height: 900 },
      { width: 1600, height: 1200 },
    )
    expect(cropped.x).toBeLessThan(30)
    expect(cropped.x).toBeGreaterThanOrEqual(6)
    expect(cropped.y).toBeCloseTo(50, 5)
  })

  it('极端坐标被夹在安全区内', () => {
    const corner = mapHotspot(
      { x: 0, y: 0 },
      { width: 1600, height: 900 },
      { width: 1600, height: 1200 },
    )
    expect(corner.x).toBeGreaterThanOrEqual(6)
    expect(corner.y).toBeGreaterThanOrEqual(8)
  })

  it('没有布局尺寸时退回原始图像百分比', () => {
    expect(mapHotspot({ x: 12, y: 34 }, { width: 0, height: 0 }, { width: 0, height: 0 })).toEqual({
      x: 12,
      y: 34,
    })
  })
})
