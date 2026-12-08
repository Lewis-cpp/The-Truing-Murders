/** 场景图上的热点槽位。案件数据还没有物件坐标，先按稳定顺序摆放，避免每次打开位置漂移。 */
export interface Hotspot {
  x: number
  y: number
}

const SLOTS: Hotspot[] = [
  { x: 72, y: 34 },
  { x: 52, y: 58 },
  { x: 30, y: 36 },
  { x: 12, y: 54 },
  { x: 82, y: 60 },
  { x: 62, y: 28 },
  { x: 40, y: 64 },
  { x: 20, y: 30 },
]

export function hotspotSlots(count: number): Hotspot[] {
  return Array.from({ length: Math.max(0, count) }, (_, index) => SLOTS[index % SLOTS.length])
}
