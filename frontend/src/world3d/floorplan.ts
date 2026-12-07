// The institute floor in metres: x runs east, z runs south, y up. Geometry only: no case
// facts. Names and descriptions of rooms, actions and people come from the backend.

// shortcut: only case_001 has a 3D floor; turn into a per-case module map when a second 3D case exists
export const WORLD_CASE_ID = 'case_001'

export interface Rect {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface Box3 {
  min: Vec3
  max: Vec3
}

export type RegionId = 'HALL' | 'S01' | 'S02' | 'S03' | 'S04'
export type Surface = 'carpet' | 'terrazzo' | 'laminate' | 'raised' | 'concrete'
export type PropKind = 'device' | 'physical'

export const CEILING = 3.4
export const EYE_HEIGHT = 1.62
export const PLAYER_RADIUS = 0.36
export const WALL_T = 0.2
export const DOOR_WIDTH = 1.35
export const DOOR_HEIGHT = 2.35

export const HALL: Rect = { minX: -11.2, maxX: 11.2, minZ: -2.2, maxZ: 2.2 }

export interface RoomSpec {
  id: Exclude<RegionId, 'HALL'>
  /** Door-plate label; the HUD prefers the backend scene name once the room is open. */
  label: string
  rect: Rect
  surface: Surface
  /** Where a floorplan teleport lands: inside the room, just past its door. */
  entry: { x: number; z: number; yaw: number }
}

// yaw 0 looks north (-z); positive yaw turns west.
export const ROOMS: RoomSpec[] = [
  {
    id: 'S01',
    label: '档案室',
    rect: { minX: -10.0, maxX: -0.8, minZ: -9.6, maxZ: -2.2 },
    surface: 'carpet',
    entry: { x: -5.4, z: -3.4, yaw: 0 },
  },
  {
    id: 'S02',
    label: '资料室',
    rect: { minX: -10.0, maxX: -0.8, minZ: 2.2, maxZ: 9.6 },
    surface: 'laminate',
    entry: { x: -5.4, z: 3.4, yaw: Math.PI },
  },
  {
    id: 'S03',
    label: '数据间',
    rect: { minX: 0.8, maxX: 10.0, minZ: -9.6, maxZ: -2.2 },
    surface: 'raised',
    entry: { x: 5.4, z: -3.4, yaw: 0 },
  },
  {
    id: 'S04',
    label: '配电值班室',
    rect: { minX: 0.8, maxX: 10.0, minZ: 2.2, maxZ: 9.6 },
    surface: 'concrete',
    entry: { x: 5.4, z: 3.4, yaw: Math.PI },
  },
]

export const REGION_LABELS: Record<RegionId, string> = {
  HALL: '中央走廊',
  S01: '档案室',
  S02: '资料室',
  S03: '数据间',
  S04: '配电值班室',
}

export const SPAWN = ROOMS[0].entry

export interface DoorSpec {
  id: string
  sceneId: RoomSpec['id']
  x: number
  /** The wall line the door sits in (z = ±2.2). */
  z: number
}

export const DOORS: DoorSpec[] = [
  { id: 'D_S01', sceneId: 'S01', x: -5.4, z: -2.2 },
  { id: 'D_S02', sceneId: 'S02', x: -5.4, z: 2.2 },
  { id: 'D_S03', sceneId: 'S03', x: 5.4, z: -2.2 },
  { id: 'D_S04', sceneId: 'S04', x: 5.4, z: 2.2 },
]

export interface PropSpec {
  actionId: string
  sceneId: RoomSpec['id']
  kind: PropKind
  /** Centre of the interactive volume and its full size. */
  at: Vec3
  size: Vec3
  /** Name of the inspection rig (a device or a bench), not of what it shows. */
  rig: string
  /** Generic survey steps; the findings themselves come from the backend. */
  steps: string[]
}

export const PROPS: PropSpec[] = [
  {
    actionId: 'A01',
    sceneId: 'S01',
    kind: 'device',
    at: { x: -4.2, y: 1.45, z: -2.36 },
    size: { x: 0.36, y: 0.48, z: 0.12 },
    rig: '门禁终端屏',
    steps: ['唤醒备用电源日志', '筛选案发时段记录'],
  },
  {
    actionId: 'A02',
    sceneId: 'S01',
    kind: 'physical',
    at: { x: -5.1, y: 0.86, z: -7.1 },
    size: { x: 0.5, y: 0.2, z: 0.4 },
    rig: '现场物证检视台',
    steps: ['检查物证表面', '核对检验袋记录'],
  },
  {
    actionId: 'A03',
    sceneId: 'S01',
    kind: 'physical',
    at: { x: -9.55, y: 1.1, z: -5.6 },
    size: { x: 0.5, y: 0.4, z: 0.6 },
    rig: '封存卷宗核对夹',
    steps: ['拆封核对清单', '检查抽屉痕迹'],
  },
  {
    actionId: 'A04',
    sceneId: 'S01',
    kind: 'physical',
    at: { x: -0.95, y: 1.15, z: -8.0 },
    size: { x: 0.14, y: 2.2, z: 1.0 },
    rig: '门窗勘验视角',
    steps: ['核验侧门封条', '检查窗框护栏'],
  },
  {
    actionId: 'A05',
    sceneId: 'S02',
    kind: 'physical',
    at: { x: -5.6, y: 1.1, z: 5.4 },
    size: { x: 0.5, y: 0.1, z: 0.36 },
    rig: '登记簿翻页',
    steps: ['翻到当日登记页', '标记高亮记录栏'],
  },
  {
    actionId: 'A06',
    sceneId: 'S02',
    kind: 'device',
    at: { x: -9.25, y: 0.6, z: 8.9 },
    size: { x: 0.9, y: 1.2, z: 0.72 },
    rig: '复印机状态面板',
    steps: ['查询近期任务队列', '打印任务回执'],
  },
  {
    actionId: 'A07',
    sceneId: 'S03',
    kind: 'device',
    at: { x: 5.4, y: 1.2, z: -8.2 },
    size: { x: 0.7, y: 0.6, z: 0.5 },
    rig: '服务器索引终端',
    steps: ['挂载只读备份分区', '检索最近批次索引'],
  },
  {
    actionId: 'A08',
    sceneId: 'S03',
    kind: 'device',
    at: { x: 8.6, y: 1.12, z: -3.4 },
    size: { x: 1.2, y: 0.5, z: 0.6 },
    rig: '签名快照校验台',
    steps: ['校验签名完整性', '执行逐项差异比对'],
  },
  {
    actionId: 'A09',
    sceneId: 'S03',
    kind: 'physical',
    at: { x: 8.8, y: 0.82, z: -8.6 },
    size: { x: 0.5, y: 0.1, z: 0.4 },
    rig: '手写草稿检视',
    steps: ['翻阅批注页', '标记关键备注栏'],
  },
  {
    actionId: 'A10',
    sceneId: 'S04',
    kind: 'physical',
    at: { x: 7.7, y: 1.45, z: 9.46 },
    size: { x: 0.34, y: 0.46, z: 0.1 },
    rig: '挂板工单夹',
    steps: ['展开当日工单', '核对签字与审批栏'],
  },
  {
    actionId: 'A11',
    sceneId: 'S04',
    kind: 'device',
    at: { x: 5.0, y: 1.35, z: 8.86 },
    size: { x: 1.6, y: 1.1, z: 0.14 },
    rig: '配电控制与校时面板',
    steps: ['切换回路通断日志', '切换时钟同步状态'],
  },
  {
    actionId: 'A12',
    sceneId: 'S04',
    kind: 'device',
    at: { x: 2.0, y: 0.86, z: 6.0 },
    size: { x: 0.5, y: 0.2, z: 0.6 },
    rig: '值班通话记录仪',
    steps: ['读取晚间来电明细', '播放并转写记录'],
  },
]

export interface NpcAnchor {
  npcId: string
  x: number
  z: number
  /** Resting facing (front = (sin yaw, cos yaw)) before the person turns to the player. */
  yaw: number
  /** Clothing colours: coat, shirt/accent, trousers. Art direction, not data. */
  palette: [number, number, number]
  extra: 'glasses' | 'folder' | 'jacket' | 'notebook'
}

export const NPCS: NpcAnchor[] = [
  {
    npcId: 'NPC01',
    x: -10.2,
    z: 1.0,
    yaw: Math.PI / 2,
    palette: [0x34373d, 0xa9acb1, 0x24262b],
    extra: 'glasses',
  },
  {
    npcId: 'NPC02',
    x: -3.0,
    z: 1.7,
    yaw: Math.PI,
    palette: [0x9a9da3, 0xe1ddd5, 0x3b3d44],
    extra: 'folder',
  },
  {
    npcId: 'NPC03',
    x: 6.9,
    z: 1.55,
    yaw: Math.PI,
    palette: [0x1f3350, 0x6d7f96, 0x23272e],
    extra: 'jacket',
  },
  {
    npcId: 'NPC04',
    x: 7.0,
    z: -1.55,
    yaw: 0,
    palette: [0x2a2c33, 0xbebcb6, 0x2b2d33],
    extra: 'notebook',
  },
]

/** Windows the rain is heard through: the hall's west glass wall and the archive grille. */
export const WINDOWS = [
  { x: -11.2, z: 0 },
  { x: -0.8, z: -5.6 },
]

export interface Furniture {
  id: string
  sceneId: RegionId
  rect: Rect
  height: number
}

function rectAt(x: number, z: number, w: number, d: number): Rect {
  return { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 }
}

// Solid furniture the player walks around. The scene builders draw the same footprints.
export const FURNITURE: Furniture[] = [
  { id: 'desk_s01', sceneId: 'S01', rect: rectAt(-5.6, -7.25, 1.8, 0.85), height: 0.76 },
  { id: 'cabinet_s01', sceneId: 'S01', rect: rectAt(-9.6, -5.6, 0.7, 1.4), height: 1.9 },
  { id: 'shelf_s01_a', sceneId: 'S01', rect: rectAt(-2.4, -7.6, 0.8, 3.2), height: 2.2 },
  { id: 'shelf_s01_b', sceneId: 'S01', rect: rectAt(-8.6, -8.9, 2.4, 0.6), height: 2.2 },
  { id: 'counter_s02', sceneId: 'S02', rect: rectAt(-5.4, 5.4, 2.6, 0.7), height: 1.05 },
  { id: 'copier_s02', sceneId: 'S02', rect: rectAt(-9.25, 8.9, 0.9, 0.72), height: 1.2 },
  { id: 'shelf_s02_a', sceneId: 'S02', rect: rectAt(-1.25, 6.2, 0.7, 5.0), height: 2.2 },
  { id: 'shelf_s02_b', sceneId: 'S02', rect: rectAt(-5.8, 9.15, 4.2, 0.7), height: 2.2 },
  { id: 'desk_s02', sceneId: 'S02', rect: rectAt(-7.6, 3.6, 1.4, 0.8), height: 0.76 },
  { id: 'racks_s03_a', sceneId: 'S03', rect: rectAt(1.6, -6.5, 0.9, 5.0), height: 2.1 },
  { id: 'racks_s03_b', sceneId: 'S03', rect: rectAt(3.3, -6.5, 0.9, 5.0), height: 2.1 },
  { id: 'mainrack_s03', sceneId: 'S03', rect: rectAt(5.4, -9.15, 1.6, 0.8), height: 2.2 },
  { id: 'terminal_s03', sceneId: 'S03', rect: rectAt(5.4, -8.2, 0.8, 0.5), height: 1.0 },
  { id: 'glassdesk_s03', sceneId: 'S03', rect: rectAt(8.6, -3.4, 1.6, 0.7), height: 0.9 },
  { id: 'workdesk_s03', sceneId: 'S03', rect: rectAt(8.8, -8.7, 1.4, 0.8), height: 0.76 },
  { id: 'cabinet_s04', sceneId: 'S04', rect: rectAt(5.0, 9.25, 3.4, 0.7), height: 2.2 },
  { id: 'dutydesk_s04', sceneId: 'S04', rect: rectAt(2.0, 6.0, 0.9, 2.0), height: 0.76 },
  { id: 'sofa_hall', sceneId: 'HALL', rect: rectAt(-8.4, -1.7, 2.2, 0.8), height: 0.8 },
  { id: 'table_hall', sceneId: 'HALL', rect: rectAt(-8.4, -0.4, 1.1, 0.6), height: 0.42 },
]

export interface WallSegment {
  rect: Rect
  /** 'glass' walls let light through but still stop the player. */
  kind: 'solid' | 'glass'
}

/** A wall along x at z, from x0 to x1, with door gaps centred at `gaps`. */
function wallX(z: number, x0: number, x1: number, gaps: number[] = []): WallSegment[] {
  const cuts = gaps.map((g) => [g - DOOR_WIDTH / 2, g + DOOR_WIDTH / 2]).sort((a, b) => a[0] - b[0])
  const out: WallSegment[] = []
  let from = x0
  for (const [a, b] of cuts) {
    if (a > from) out.push({ rect: rectAt((from + a) / 2, z, a - from, WALL_T), kind: 'solid' })
    from = b
  }
  if (x1 > from) out.push({ rect: rectAt((from + x1) / 2, z, x1 - from, WALL_T), kind: 'solid' })
  return out
}

function wallZ(x: number, z0: number, z1: number, kind: WallSegment['kind'] = 'solid') {
  return { rect: rectAt(x, (z0 + z1) / 2, WALL_T, z1 - z0), kind }
}

const doorXs = (z: number) => DOORS.filter((d) => d.z === z).map((d) => d.x)

export const WALLS: WallSegment[] = [
  ...wallX(HALL.minZ, HALL.minX, HALL.maxX, doorXs(HALL.minZ)),
  ...wallX(HALL.maxZ, HALL.minX, HALL.maxX, doorXs(HALL.maxZ)),
  wallZ(HALL.minX, HALL.minZ, HALL.maxZ, 'glass'),
  wallZ(HALL.maxX, HALL.minZ, HALL.maxZ),
  ...ROOMS.flatMap((room) => {
    const { minX, maxX, minZ, maxZ } = room.rect
    const north = minZ < 0
    return [
      wallZ(minX, minZ, maxZ),
      wallZ(maxX, minZ, maxZ),
      ...wallX(north ? minZ : maxZ, minX - WALL_T / 2, maxX + WALL_T / 2),
    ]
  }),
]

/** The leaf of a closed door, as a collider. */
export function doorRect(door: DoorSpec): Rect {
  return rectAt(door.x, door.z, DOOR_WIDTH, 0.12)
}

export function inRect(rect: Rect, x: number, z: number): boolean {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ
}

export function regionAt(x: number, z: number): RegionId {
  return ROOMS.find((room) => inRect(room.rect, x, z))?.id ?? 'HALL'
}

export function surfaceAt(x: number, z: number): Surface {
  return ROOMS.find((room) => inRect(room.rect, x, z))?.surface ?? 'terrazzo'
}

function circleHits(rect: Rect, x: number, z: number, r: number): boolean {
  const cx = Math.max(rect.minX, Math.min(x, rect.maxX))
  const cz = Math.max(rect.minZ, Math.min(z, rect.maxZ))
  return (x - cx) ** 2 + (z - cz) ** 2 < r * r
}

/** Moves a circle by (dx, dz) one axis at a time, so it slides along walls instead of
 *  stopping dead. Sub-steps keep a fast frame from tunnelling through a thin wall. */
export function moveWithCollision(
  pos: { x: number; z: number },
  dx: number,
  dz: number,
  radius: number,
  colliders: Rect[],
): { x: number; z: number } {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (radius * 0.5)))
  let { x, z } = pos
  for (let i = 0; i < steps; i++) {
    const nx = x + dx / steps
    if (!colliders.some((c) => circleHits(c, nx, z, radius))) x = nx
    const nz = z + dz / steps
    if (!colliders.some((c) => circleHits(c, x, nz, radius))) z = nz
  }
  return { x, z }
}

/** Static colliders: walls, furniture and the people standing in the hall. */
export function staticColliders(): Rect[] {
  return [
    ...WALLS.map((w) => w.rect),
    ...FURNITURE.map((f) => f.rect),
    ...NPCS.map((n) => rectAt(n.x, n.z, 0.5, 0.5)),
  ]
}

/** 0..1 loudness of the rain: near a window it swells, deep in sealed rooms it is muffled. */
export function rainProximity(x: number, z: number): number {
  const d = Math.min(...WINDOWS.map((w) => Math.hypot(w.x - x, w.z - z)))
  const near = Math.max(0, 1 - d / 9)
  const region = regionAt(x, z)
  const muffle = region === 'S03' || region === 'S04' ? 0.55 : 1
  return (0.3 + 0.7 * near) * muffle
}

export function propFor(actionId: string): PropSpec | undefined {
  return PROPS.find((p) => p.actionId === actionId)
}
