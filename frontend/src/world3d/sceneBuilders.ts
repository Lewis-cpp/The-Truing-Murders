// Builds the floor from the floorplan tables: walls and floors with world-scaled UVs, the
// furniture, twelve composite props, four doors with card readers, four people and the
// lights. Only geometry and art direction live here; nothing names a case fact.
import * as THREE from 'three'
import {
  CEILING,
  DOOR_HEIGHT,
  DOOR_WIDTH,
  DOORS,
  HALL,
  NPCS,
  PROPS,
  ROOMS,
  WALL_T,
  WALLS,
  WORLD_CASE_ID,
  inRect,
  type Box3,
  type DoorSpec,
  type NpcAnchor,
  type Rect,
} from './floorplan'
import { portraitFor } from '../assets/stageManifest'
import {
  floorShadowTexture,
  labelMaterial,
  ledMaterial,
  portraitCutoutTexture,
  rainGlassTexture,
  screenMaterial,
  surfaceMaterial,
  type Surface,
} from './textures'

export interface DoorRig {
  spec: DoorSpec
  pivot: THREE.Object3D
  led: THREE.MeshStandardMaterial
  /** 0 closed .. 1 open, eased toward `target` each frame. */
  open: number
  target: number
  unlocked: boolean
  box: Box3
}

export interface PropRig {
  holder: THREE.Group
  placeholder: THREE.Group
  beacon: THREE.Mesh
  beaconMat: THREE.MeshStandardMaterial
}

export interface NpcRig {
  anchor: NpcAnchor
  group: THREE.Group
  placeholder: THREE.Group
  portraitMesh: THREE.Mesh
  portraitMat: THREE.MeshStandardMaterial
  portraitUrl: string | null
  yaw: number
  box: Box3
  setPortrait(url: string | null, dimmed: boolean): void
}

export interface BuiltWorld {
  root: THREE.Group
  props: Map<string, PropRig>
  doors: Map<string, DoorRig>
  npcs: Map<string, NpcRig>
  occluders: Box3[]
  flicker: { light: THREE.SpotLight; tube: THREE.MeshStandardMaterial }
  alarm: { light: THREE.PointLight; dome: THREE.MeshStandardMaterial }
  copier: THREE.PointLight
  lightning: { light: THREE.DirectionalLight; sky: THREE.MeshBasicMaterial }
  rain: THREE.LineSegments
  glass: THREE.Texture
}

// ---------------------------------------------------------------- helpers

const matCache = new Map<string, THREE.MeshStandardMaterial>()

function mat(color: number, roughness = 0.7, metalness = 0, emissive = 0, intensity = 1) {
  const key = `${color}:${roughness}:${metalness}:${emissive}:${intensity}`
  let m = matCache.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      emissive,
      emissiveIntensity: intensity,
    })
    matCache.set(key, m)
  }
  return m
}

/** A box whose UVs are in metres / tile, so a shared texture tiles at a steady scale. */
function uvBox(w: number, h: number, d: number, tile = 1): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d)
  const uv = g.attributes.uv
  const dims = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ]
  for (let f = 0; f < 6; f++)
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i
      uv.setXY(k, (uv.getX(k) * dims[f][0]) / tile, (uv.getY(k) * dims[f][1]) / tile)
    }
  return g
}

type Mat = THREE.Material | THREE.Material[]

/** Adds a box standing on `y` (its bottom), centred on x/z. */
function box(
  parent: THREE.Object3D,
  m: Mat,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  tile = 1,
) {
  const mesh = new THREE.Mesh(uvBox(w, h, d, tile), m)
  mesh.position.set(x, y + h / 2, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function cyl(
  parent: THREE.Object3D,
  m: Mat,
  r: number,
  h: number,
  x: number,
  y: number,
  z: number,
  seg = 16,
  rTop = r,
) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, r, h, seg), m)
  mesh.position.set(x, y + h / 2, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function plane(
  parent: THREE.Object3D,
  m: Mat,
  w: number,
  d: number,
  x: number,
  y: number,
  z: number,
  tile: number,
  facing: 'up' | 'down',
) {
  const g = new THREE.PlaneGeometry(w, d)
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * d) / tile)
  const mesh = new THREE.Mesh(g, m)
  mesh.rotation.x = facing === 'up' ? -Math.PI / 2 : Math.PI / 2
  mesh.position.set(x, y, z)
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function rectBox(rect: Rect, y0: number, y1: number): Box3 {
  return { min: { x: rect.minX, y: y0, z: rect.minZ }, max: { x: rect.maxX, y: y1, z: rect.maxZ } }
}

function spot(
  parent: THREE.Object3D,
  color: number,
  intensity: number,
  at: [number, number, number],
  to: [number, number, number],
  angle: number,
  distance: number,
  shadow = false,
) {
  const light = new THREE.SpotLight(color, intensity, distance, angle, 0.6, 1.6)
  light.position.set(...at)
  light.target.position.set(...to)
  light.castShadow = shadow
  if (shadow) {
    light.shadow.mapSize.set(1024, 1024)
    light.shadow.bias = -0.0006
    light.shadow.radius = 4
    light.shadow.normalBias = 0.02
  }
  parent.add(light, light.target)
  return light
}

function point(
  parent: THREE.Object3D,
  color: number,
  intensity: number,
  at: [number, number, number],
  distance: number,
) {
  const light = new THREE.PointLight(color, intensity, distance, 1.8)
  light.position.set(...at)
  parent.add(light)
  return light
}

function lamp(parent: THREE.Object3D, x: number, y: number, z: number, shade: number) {
  const metal = surfaceMaterial('darkMetal')
  cyl(parent, metal, 0.08, 0.02, x, y, z)
  cyl(parent, metal, 0.012, 0.36, x, y + 0.02, z)
  cyl(parent, mat(shade, 0.6, 0.2), 0.12, 0.12, x, y + 0.36, z, 20, 0.05)
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 12, 8),
    mat(0xfff1d6, 0.3, 0, 0xffd8a0, 3),
  )
  bulb.position.set(x, y + 0.38, z)
  parent.add(bulb)
}

// ---------------------------------------------------------------- architecture

const roomWall: Record<string, Surface> = {
  S01: 'wallPanel',
  S02: 'greenPaint',
  S03: 'concrete',
  S04: 'concrete',
}
const floorTile: Record<string, number> = {
  carpet: 1,
  laminate: 2,
  raised: 0.6,
  floorConcrete: 3,
  terrazzo: 1.2,
}

function buildShell(root: THREE.Group, occluders: Box3[]) {
  const regions: { rect: Rect; surface: Surface }[] = [
    { rect: HALL, surface: 'terrazzo' },
    ...ROOMS.map((r) => ({
      rect: r.rect,
      surface: (r.surface === 'concrete' ? 'floorConcrete' : r.surface) as Surface,
    })),
  ]
  for (const { rect, surface } of regions) {
    const w = rect.maxX - rect.minX
    const d = rect.maxZ - rect.minZ
    const cx = (rect.minX + rect.maxX) / 2
    const cz = (rect.minZ + rect.maxZ) / 2
    plane(root, surfaceMaterial(surface), w, d, cx, 0, cz, floorTile[surface] ?? 1, 'up')
    plane(root, surfaceMaterial('ceiling'), w, d, cx, CEILING, cz, 0.6, 'down')
  }
  const skirting = surfaceMaterial('darkMetal')
  for (const wall of WALLS) {
    const { rect } = wall
    const w = rect.maxX - rect.minX
    const d = rect.maxZ - rect.minZ
    const cx = (rect.minX + rect.maxX) / 2
    const cz = (rect.minZ + rect.maxZ) / 2
    occluders.push(rectBox(rect, 0, CEILING))
    if (wall.kind === 'glass') continue
    const room = ROOMS.find((r) =>
      inRect(
        {
          minX: r.rect.minX - 0.15,
          maxX: r.rect.maxX + 0.15,
          minZ: r.rect.minZ - 0.15,
          maxZ: r.rect.maxZ + 0.15,
        },
        cx,
        cz,
      ),
    )
    const onHallLine = Math.abs(Math.abs(cz) - HALL.maxZ) < 0.01 && d < 0.3
    const surface = onHallLine || !room ? 'concrete' : roomWall[room.id]
    box(root, surfaceMaterial(surface), w, CEILING, d, cx, 0, cz, 2)
    box(root, skirting, w + 0.02, 0.12, d + 0.02, cx, 0, cz)
  }
  // Lintels over the four door openings.
  for (const door of DOORS) {
    box(
      root,
      surfaceMaterial('concrete'),
      DOOR_WIDTH,
      CEILING - DOOR_HEIGHT,
      WALL_T,
      door.x,
      DOOR_HEIGHT,
      door.z,
      2,
    )
  }
}

/** The hall's west end: a full-height rain window with lightning beyond. */
function buildWindow(root: THREE.Group) {
  const glass = rainGlassTexture()
  const pane = new THREE.Mesh(
    new THREE.PlaneGeometry(HALL.maxZ - HALL.minZ, CEILING),
    new THREE.MeshStandardMaterial({
      color: 0x9fb4c8,
      transparent: true,
      opacity: 0.16,
      roughness: 0.05,
      metalness: 0.2,
      alphaMap: glass,
      emissive: 0x1a2633,
      emissiveMap: glass,
    }),
  )
  pane.rotation.y = Math.PI / 2
  pane.position.set(HALL.minX + 0.02, CEILING / 2, 0)
  root.add(pane)
  const frame = surfaceMaterial('darkMetal')
  for (let z = HALL.minZ; z <= HALL.maxZ + 0.01; z += (HALL.maxZ - HALL.minZ) / 4)
    box(root, frame, 0.1, CEILING, 0.06, HALL.minX + 0.04, 0, z)
  box(root, frame, 0.12, 0.06, HALL.maxZ - HALL.minZ, HALL.minX + 0.04, 1.0, 0)
  box(root, frame, 0.2, 0.08, HALL.maxZ - HALL.minZ, HALL.minX + 0.1, 0, 0)
  const sky = new THREE.MeshBasicMaterial({ color: 0x0b1420 })
  const far = new THREE.Mesh(new THREE.PlaneGeometry(14, 10), sky)
  far.rotation.y = Math.PI / 2
  far.position.set(-17, 3, 0)
  root.add(far)
  // Silhouettes of the campus across the yard.
  const dark = mat(0x05070a, 1)
  for (const [z, h, w] of [
    [-4, 4.5, 3],
    [0.5, 6.5, 2.5],
    [4.2, 3.8, 3.4],
  ])
    box(root, dark, 1, h, w, -16, 0, z)
  const light = new THREE.DirectionalLight(0xbcd2ff, 0)
  light.position.set(-20, 8, 1)
  light.target.position.set(0, 0, 0)
  root.add(light, light.target)

  const count = 700
  const positions = new Float32Array(count * 6)
  for (let i = 0; i < count; i++) {
    const x = -15.5 + Math.random() * 4
    const y = Math.random() * 7
    const z = -5 + Math.random() * 10
    positions.set([x, y, z, x + 0.02, y - 0.35, z], i * 6)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const rain = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({ color: 0x8fa6c0, transparent: true, opacity: 0.35 }),
  )
  rain.frustumCulled = false
  root.add(rain)
  return { glass, sky, light, rain }
}

// ---------------------------------------------------------------- shared furniture

let books: { m: THREE.Matrix4; c: THREE.Color }[] = []

function shelfUnit(
  parent: THREE.Object3D,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  alongX: boolean,
  levels = 5,
  fill = 0.85,
) {
  const frame = surfaceMaterial('darkMetal')
  const len = alongX ? w : d
  const depth = alongX ? d : w
  const sides = alongX ? [x - w / 2, x + w / 2] : [z - d / 2, z + d / 2]
  for (const s of sides)
    box(parent, frame, alongX ? 0.03 : w, h, alongX ? d : 0.03, alongX ? s : x, 0, alongX ? z : s)
  const r = mulberry(Math.round((x + 20) * 100 + z * 7))
  for (let i = 0; i < levels; i++) {
    const y = 0.08 + (i * (h - 0.2)) / (levels - 1)
    box(parent, frame, w, 0.025, d, x, y, z)
    if (i === levels - 1) continue
    let cursor = -len / 2 + 0.04
    while (cursor < len / 2 - 0.06) {
      const bw = 0.03 + r() * 0.05
      if (r() > fill) {
        cursor += bw * 2
        continue
      }
      const bh = 0.2 + r() * 0.13
      const bd = depth * (0.55 + r() * 0.3)
      const m = new THREE.Matrix4().compose(
        alongX
          ? new THREE.Vector3(x + cursor + bw / 2, y + 0.025 + bh / 2, z)
          : new THREE.Vector3(x, y + 0.025 + bh / 2, z + cursor + bw / 2),
        new THREE.Quaternion(),
        alongX ? new THREE.Vector3(bw, bh, bd) : new THREE.Vector3(bd, bh, bw),
      )
      const hue = [0.02, 0.08, 0.58, 0.33, 0.1][Math.floor(r() * 5)]
      books.push({ m, c: new THREE.Color().setHSL(hue, 0.25 + r() * 0.25, 0.14 + r() * 0.16) })
      cursor += bw + 0.004
    }
  }
}

function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function desk(
  parent: THREE.Object3D,
  x: number,
  z: number,
  w: number,
  d: number,
  top: Surface = 'wood',
) {
  box(parent, surfaceMaterial(top), w, 0.04, d, x, 0.72, z, 1)
  const legs = surfaceMaterial('darkMetal')
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      box(parent, legs, 0.05, 0.72, 0.05, x + sx * (w / 2 - 0.06), 0, z + sz * (d / 2 - 0.06))
}

function chair(parent: THREE.Object3D, x: number, z: number, yaw: number) {
  const g = new THREE.Group()
  g.position.set(x, 0, z)
  g.rotation.y = yaw
  const seat = surfaceMaterial('leather')
  box(g, seat, 0.48, 0.08, 0.46, 0, 0.44, 0)
  box(g, seat, 0.46, 0.5, 0.06, 0, 0.55, -0.22)
  cyl(g, surfaceMaterial('darkMetal'), 0.03, 0.42, 0, 0.02, 0)
  cyl(g, surfaceMaterial('darkMetal'), 0.26, 0.03, 0, 0, 0, 5)
  parent.add(g)
}

function monitor(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  tint: string,
  yaw = 0,
  seed = 1,
) {
  const g = new THREE.Group()
  g.position.set(x, y, z)
  g.rotation.y = yaw
  const shell = surfaceMaterial('darkMetal')
  box(g, shell, 0.08, 0.02, 0.12, 0, 0, 0)
  box(g, shell, 0.03, h * 0.5, 0.03, 0, 0.02, -0.02)
  box(g, shell, w, h, 0.035, 0, h * 0.35, 0)
  box(g, screenMaterial(tint, 10, seed), w - 0.03, h - 0.03, 0.004, 0, h * 0.35 + 0.015, 0.019)
  parent.add(g)
  return g
}

// ---------------------------------------------------------------- props

function propGroup(root: THREE.Group, props: Map<string, PropRig>, actionId: string) {
  const holder = new THREE.Group()
  holder.name = `prop_${actionId}`
  holder.userData.interactableId = `prop:${actionId}`
  const placeholder = new THREE.Group()
  placeholder.name = `prop_${actionId}_mesh`
  holder.add(placeholder)

  // Subtle uninvestigated clue glint: rewards scanning the room, hides once completed.
  const spec = PROPS.find((p) => p.actionId === actionId)
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xffd58a,
    emissive: 0xd49a45,
    emissiveIntensity: 1.55,
    roughness: 0.25,
    transparent: true,
    opacity: 0.78,
  })
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), beaconMat)
  if (spec) {
    beacon.position.set(spec.at.x, spec.at.y + Math.min(0.32, spec.size.y / 2 + 0.08), spec.at.z)
  }
  beacon.visible = false
  holder.add(beacon)

  root.add(holder)
  props.set(actionId, { holder, placeholder, beacon, beaconMat })
  return placeholder
}

function buildS01(root: THREE.Group, props: Map<string, PropRig>) {
  // Desk, lamp and chair face the spawn point.
  desk(root, -5.6, -7.25, 1.8, 0.85)
  box(root, surfaceMaterial('wood'), 0.5, 0.6, 0.75, -6.2, 0.1, -7.25)
  chair(root, -5.6, -8.0, 0)
  lamp(root, -6.25, 0.76, -7.5, 0x5a4630)
  box(root, surfaceMaterial('paper'), 0.3, 0.01, 0.22, -5.9, 0.76, -7.35)

  const a01 = propGroup(root, props, 'A01')
  box(a01, surfaceMaterial('darkMetal'), 0.34, 0.46, 0.06, -4.2, 1.22, -2.33)
  box(a01, screenMaterial('#5fb4ff', 7, 3), 0.26, 0.18, 0.006, -4.2, 1.46, -2.363)
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      box(
        a01,
        mat(0x2a2f36, 0.5, 0.3),
        0.05,
        0.03,
        0.012,
        -4.28 + c * 0.08,
        1.25 + r * 0.05,
        -2.365,
      )
  box(a01, mat(0x113355, 0.3, 0, 0x3aa0ff, 3), 0.02, 0.02, 0.01, -4.07, 1.62, -2.365)

  const a02 = propGroup(root, props, 'A02')
  const bronze = mat(0x7a5230, 0.32, 1)
  cyl(a02, bronze, 0.05, 0.065, -4.98, 0.76, -7.02, 24)
  cyl(a02, bronze, 0.018, 0.04, -4.98, 0.825, -7.02, 12)
  box(
    a02,
    new THREE.MeshStandardMaterial({
      color: 0xdde6ee,
      transparent: true,
      opacity: 0.45,
      roughness: 0.15,
    }),
    0.22,
    0.012,
    0.3,
    -5.24,
    0.76,
    -7.14,
  )
  box(a02, surfaceMaterial('paper'), 0.1, 0.002, 0.08, -5.24, 0.772, -7.22)
  box(a02, mat(0xd9b532, 0.5), 0.07, 0.05, 0.02, -4.86, 0.76, -7.2)

  // Open cabinet on the west wall holding the sealed box.
  const steel = surfaceMaterial('metal')
  box(root, steel, 0.04, 1.9, 1.4, -9.93, 0, -5.6)
  for (const z of [-6.3, -4.9]) box(root, steel, 0.66, 1.9, 0.03, -9.62, 0, z)
  for (const y of [0, 0.45, 0.88, 1.32, 1.88]) box(root, steel, 0.66, 0.02, 1.4, -9.62, y, -5.6)
  const leaf = box(root, steel, 0.02, 1.86, 0.68, -9.0, 0.02, -6.55)
  leaf.rotation.y = -0.5
  const a03 = propGroup(root, props, 'A03')
  box(a03, surfaceMaterial('cardboard'), 0.44, 0.3, 0.52, -9.56, 0.9, -5.6)
  box(a03, surfaceMaterial('sealTape'), 0.45, 0.004, 0.08, -9.56, 1.2, -5.6)
  box(a03, surfaceMaterial('sealTape'), 0.004, 0.2, 0.08, -9.33, 0.98, -5.6)
  for (let i = 0; i < 6; i++)
    box(
      root,
      mat([0x3a2a20, 0x26323d, 0x4a3b2a][i % 3], 0.8),
      0.3,
      0.3,
      0.06,
      -9.6,
      0.47,
      -6.1 + i * 0.12,
    )
  box(root, surfaceMaterial('cardboard'), 0.44, 0.28, 0.5, -9.56, 1.34, -5.9)

  // Sealed side door and grille window on the east wall.
  const a04 = propGroup(root, props, 'A04')
  box(a04, surfaceMaterial('darkMetal'), 0.06, 2.1, 0.95, -0.93, 0, -8.0)
  for (const tilt of [0.75, -0.75]) {
    const tape = box(a04, surfaceMaterial('sealTape'), 0.006, 1.3, 0.07, -0.965, 0.45, -8.0)
    tape.rotation.x = tilt
  }
  box(a04, surfaceMaterial('paper'), 0.006, 0.18, 0.14, -0.968, 1.05, -8.0)
  cyl(a04, surfaceMaterial('metal'), 0.02, 0.12, -0.99, 1.0, -7.62, 8)
  box(root, mat(0x0d1a2a, 1, 0, 0x1b3552, 0.6), 0.01, 1.0, 1.2, -0.895, 1.1, -5.6)
  for (let i = 0; i <= 6; i++) cyl(root, steel, 0.012, 1.0, -0.91, 1.1, -6.2 + i * 0.2, 8)
  box(root, steel, 0.06, 0.05, 1.3, -0.92, 1.05, -5.6)
  box(root, steel, 0.06, 0.05, 1.3, -0.92, 2.1, -5.6)

  // Mobile shelving with hand wheels, and an open rack of archive boxes.
  for (let i = 0; i < 4; i++) {
    const z = -9.0 + i * 0.8
    box(root, surfaceMaterial('metal'), 0.8, 2.2, 0.74, -2.4, 0, z)
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.012, 8, 20), steel)
    wheel.position.set(-2.82, 1.1, z)
    wheel.rotation.y = Math.PI / 2
    root.add(wheel)
  }
  shelfUnit(root, -8.6, -8.9, 2.4, 0.5, 2.2, true, 5, 0.7)
}

function buildS02(root: THREE.Group, props: Map<string, PropRig>) {
  box(root, surfaceMaterial('wood'), 2.6, 1.0, 0.6, -5.4, 0, 5.45)
  box(root, surfaceMaterial('wood'), 2.7, 0.05, 0.7, -5.4, 1.0, 5.4)
  const a05 = propGroup(root, props, 'A05')
  box(a05, mat(0x3b2418, 0.7), 0.5, 0.02, 0.34, -5.6, 1.05, 5.4)
  for (const side of [-1, 1]) {
    const page = box(
      a05,
      surfaceMaterial('paper'),
      0.23,
      0.012,
      0.32,
      -5.6 + side * 0.12,
      1.07,
      5.4,
    )
    page.rotation.z = side * -0.06
  }
  lamp(root, -4.6, 1.05, 5.3, 0x1f4a33)

  const a06 = propGroup(root, props, 'A06')
  const plastic = mat(0xb9b8b2, 0.55)
  box(a06, plastic, 0.86, 0.9, 0.66, -9.25, 0, 8.9)
  box(a06, mat(0x9c9b96, 0.5), 0.86, 0.08, 0.66, -9.25, 0.9, 8.9)
  box(a06, mat(0x6f6e6a, 0.5), 0.84, 0.18, 0.64, -9.25, 0.98, 8.92)
  for (let i = 0; i < 3; i++)
    box(a06, mat(0x8b8a85, 0.6), 0.8, 0.005, 0.01, -9.25, 0.18 + i * 0.22, 8.565)
  const panel = box(a06, mat(0x2a2c2e, 0.5), 0.36, 0.05, 0.16, -9.05, 0.9, 8.6)
  panel.rotation.x = 0.35
  box(a06, screenMaterial('#6dffa8', 5, 6), 0.14, 0.004, 0.08, -9.12, 0.95, 8.6)
  box(a06, mat(0x0d3320, 0.3, 0, 0x4dff9a, 3), 0.02, 0.01, 0.02, -8.92, 0.955, 8.56)

  shelfUnit(root, -1.25, 6.2, 0.5, 5.0, 2.2, false)
  shelfUnit(root, -5.8, 9.2, 4.2, 0.5, 2.2, true)
  desk(root, -7.6, 3.6, 1.4, 0.8)
  chair(root, -7.6, 4.3, Math.PI)
}

function buildS03(root: THREE.Group, props: Map<string, PropRig>) {
  const rackBody = surfaceMaterial('rack')
  let seed = 1
  for (const x of [1.6, 3.3]) {
    for (let i = 0; i < 5; i++) {
      const led = ledMaterial(seed++)
      box(
        root,
        [led, led, rackBody, rackBody, rackBody, rackBody],
        0.9,
        2.1,
        0.96,
        x,
        0,
        -8.5 + i * 1.0,
      )
    }
  }
  for (const x of [4.95, 5.85]) {
    const led = ledMaterial(seed++)
    box(root, [rackBody, rackBody, rackBody, rackBody, led, rackBody], 0.78, 2.2, 0.8, x, 0, -9.15)
  }
  // Cable trays above the rows.
  for (const x of [1.6, 3.3]) box(root, surfaceMaterial('metal'), 0.4, 0.06, 5.2, x, 2.8, -6.5)

  const a07 = propGroup(root, props, 'A07')
  box(a07, surfaceMaterial('darkMetal'), 0.8, 0.95, 0.5, 5.4, 0, -8.2)
  monitor(a07, 5.4, 0.95, -8.2, 0.6, 0.38, '#59d0ff', 0, 7)
  box(a07, mat(0x1c1f24, 0.6), 0.45, 0.02, 0.14, 5.4, 0.95, -8.0)

  const a08 = propGroup(root, props, 'A08')
  const glass = new THREE.MeshStandardMaterial({
    color: 0xbfd4e0,
    transparent: true,
    opacity: 0.28,
    roughness: 0.05,
    metalness: 0.1,
  })
  box(a08, glass, 1.6, 0.03, 0.7, 8.6, 0.87, -3.4)
  for (const sx of [-1, 1])
    box(a08, surfaceMaterial('metal'), 0.04, 0.87, 0.6, 8.6 + sx * 0.76, 0, -3.4)
  box(root, glass, 0.02, 1.4, 1.4, 7.72, 0.9, -3.4)
  monitor(a08, 8.3, 0.9, -3.45, 0.5, 0.32, '#8fe3ff', Math.PI, 8)
  monitor(a08, 8.9, 0.9, -3.45, 0.5, 0.32, '#8fe3ff', Math.PI, 9)

  desk(root, 8.8, -8.7, 1.4, 0.8)
  chair(root, 8.8, -8.0, Math.PI)
  lamp(root, 9.3, 0.76, -8.95, 0x6b5a33)
  const a09 = propGroup(root, props, 'A09')
  box(a09, mat(0x2b2620, 0.8), 0.42, 0.01, 0.3, 8.8, 0.76, -8.6)
  for (const side of [-1, 1])
    box(a09, surfaceMaterial('paper'), 0.2, 0.008, 0.28, 8.8 + side * 0.105, 0.772, -8.6)
  for (const [dx, dz, rot] of [
    [-0.25, 0.12, 0.2],
    [0.27, -0.1, -0.3],
    [0.3, 0.14, 0.5],
  ]) {
    const note = box(a09, mat(0xd8c35a, 0.85), 0.07, 0.003, 0.07, 8.8 + dx, 0.762, -8.6 + dz)
    note.rotation.y = rot
  }
  const pen = cyl(a09, mat(0x1a2a4a, 0.4, 0.3), 0.006, 0.14, 8.95, 0.77, -8.52, 8)
  pen.rotation.z = Math.PI / 2
}

function buildS04(root: THREE.Group, props: Map<string, PropRig>) {
  const steel = surfaceMaterial('metal')
  box(root, steel, 3.4, 2.2, 0.66, 5.0, 0, 9.25, 1)
  for (let i = 1; i < 4; i++)
    box(root, mat(0x15171a, 0.6), 0.012, 2.1, 0.01, 3.3 + i * 0.85, 0.05, 8.915)
  const a11 = propGroup(root, props, 'A11')
  box(a11, surfaceMaterial('darkMetal'), 1.6, 1.1, 0.04, 5.0, 0.8, 8.9)
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 8; c++) {
      box(a11, mat(0x111214, 0.4), 0.12, 0.18, 0.04, 4.36 + c * 0.18, 0.9 + r * 0.26, 8.87)
      box(a11, mat(0xd8d6d0, 0.4), 0.04, 0.06, 0.03, 4.36 + c * 0.18, 0.96 + r * 0.26, 8.845)
    }
  box(a11, screenMaterial('#ff5a3c', 2, 11), 0.42, 0.13, 0.01, 5.0, 1.6, 8.875)
  for (let i = 0; i < 3; i++) {
    const gauge = cyl(a11, mat(0xe7e3da, 0.4), 0.07, 0.03, 4.55 + i * 0.45, 1.42, 8.86, 24)
    gauge.rotation.x = Math.PI / 2
  }

  const a10 = propGroup(root, props, 'A10')
  box(a10, steel, 0.3, 0.42, 0.012, 7.7, 1.22, 9.48)
  box(a10, surfaceMaterial('paper'), 0.26, 0.34, 0.004, 7.7, 1.25, 9.47)
  box(a10, surfaceMaterial('darkMetal'), 0.12, 0.04, 0.03, 7.7, 1.62, 9.46)
  cyl(root, steel, 0.008, 0.06, 7.7, 1.68, 9.48, 6)

  desk(root, 2.0, 6.0, 0.9, 2.0)
  chair(root, 2.8, 6.0, -Math.PI / 2)
  lamp(root, 1.75, 0.76, 6.75, 0x6b4b2a)
  const a12 = propGroup(root, props, 'A12')
  box(a12, mat(0x24262a, 0.5, 0.2), 0.28, 0.08, 0.2, 2.0, 0.76, 5.85)
  box(a12, screenMaterial('#ffb347', 3, 12), 0.16, 0.04, 0.004, 2.08, 0.79, 5.85).rotation.y =
    Math.PI / 2
  box(a12, mat(0x1b1c1f, 0.5), 0.2, 0.07, 0.22, 2.0, 0.76, 6.2)
  box(a12, mat(0x2a2b2f, 0.45), 0.06, 0.05, 0.22, 1.94, 0.83, 6.2)

  // Galvanised conduit along the walls.
  for (const z of [9.4, 2.4]) {
    const run = cyl(root, steel, 0.03, 9.0, 5.4, 2.95, z, 10)
    run.rotation.z = Math.PI / 2
    run.position.set(5.4, 2.95, z)
  }
  for (const x of [3.6, 5.0, 6.4]) cyl(root, steel, 0.025, 0.75, x, 2.2, 9.4, 10)
}

function buildHall(root: THREE.Group) {
  const leather = surfaceMaterial('leather')
  box(root, leather, 2.2, 0.42, 0.8, -8.4, 0, -1.7)
  box(root, leather, 2.2, 0.45, 0.18, -8.4, 0.42, -2.0)
  for (const sx of [-1, 1]) box(root, leather, 0.18, 0.62, 0.8, -8.4 + sx * 1.0, 0, -1.7)
  for (const sx of [-0.5, 0.5])
    box(root, mat(0x33241c, 0.6), 0.95, 0.1, 0.6, -8.4 + sx, 0.42, -1.65)
  box(
    root,
    new THREE.MeshStandardMaterial({
      color: 0x9fb2bd,
      transparent: true,
      opacity: 0.35,
      roughness: 0.05,
    }),
    1.1,
    0.02,
    0.6,
    -8.4,
    0.4,
    -0.4,
  )
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      box(root, surfaceMaterial('metal'), 0.03, 0.4, 0.03, -8.4 + sx * 0.5, 0, -0.4 + sz * 0.26)
  const exit = new THREE.Mesh(
    new THREE.PlaneGeometry(0.6, 0.22),
    labelMaterial('安全出口', '#64ff9c'),
  )
  exit.position.set(HALL.maxX - 0.12, 2.6, 0)
  exit.rotation.y = -Math.PI / 2
  root.add(exit)
}

// ---------------------------------------------------------------- doors and people

function buildDoor(root: THREE.Group, spec: DoorSpec, label: string): DoorRig {
  const hallSide = spec.z < 0 ? 1 : -1
  const frame = surfaceMaterial('darkMetal')
  for (const sx of [-1, 1])
    box(
      root,
      frame,
      0.06,
      DOOR_HEIGHT,
      WALL_T + 0.04,
      spec.x + sx * (DOOR_WIDTH / 2 - 0.03),
      0,
      spec.z,
    )
  box(root, frame, DOOR_WIDTH, 0.06, WALL_T + 0.04, spec.x, DOOR_HEIGHT - 0.06, spec.z)

  const pivot = new THREE.Object3D()
  pivot.position.set(spec.x - DOOR_WIDTH / 2 + 0.06, 0, spec.z)
  root.add(pivot)
  const leafW = DOOR_WIDTH - 0.12
  const leaf = box(
    pivot,
    surfaceMaterial('wood'),
    leafW,
    DOOR_HEIGHT - 0.08,
    0.05,
    leafW / 2,
    0.01,
    0,
  )
  leaf.userData.interactableId = `door:${spec.sceneId}`
  box(pivot, mat(0x10161d, 0.1, 0.3, 0x0c1622, 0.4), 0.3, 0.6, 0.06, leafW / 2, 1.3, 0)
  cyl(
    pivot,
    surfaceMaterial('metal'),
    0.018,
    0.14,
    leafW - 0.1,
    1.0,
    hallSide * 0.05,
    8,
  ).rotation.x = Math.PI / 2

  const led = new THREE.MeshStandardMaterial({
    color: 0x220000,
    emissive: 0xff2a1a,
    emissiveIntensity: 3,
    roughness: 0.3,
  })
  const readerZ = spec.z + hallSide * (WALL_T / 2 + 0.015)
  box(
    root,
    surfaceMaterial('darkMetal'),
    0.1,
    0.16,
    0.03,
    spec.x + DOOR_WIDTH / 2 + 0.22,
    1.22,
    readerZ,
  )
  box(root, led, 0.03, 0.03, 0.035, spec.x + DOOR_WIDTH / 2 + 0.22, 1.4, readerZ)
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 0.23),
    labelMaterial(`${spec.sceneId} ${label}`),
  )
  plate.position.set(spec.x, 2.62, spec.z + hallSide * (WALL_T / 2 + 0.01))
  if (hallSide < 0) plate.rotation.y = Math.PI
  root.add(plate)

  return {
    spec,
    pivot,
    led,
    open: 0,
    target: 0,
    unlocked: false,
    box: {
      min: { x: spec.x - DOOR_WIDTH / 2, y: 0, z: spec.z - 0.08 },
      max: { x: spec.x + DOOR_WIDTH / 2, y: DOOR_HEIGHT, z: spec.z + 0.08 },
    },
  }
}

/** A 2.5D HD painted portrait cut cleanly out of its dark backdrop, grounded by a soft
 *  floor contact shadow and rim ring, and live-synced with the suspect's display_state.
 *  Wrapped inside `placeholder` so dropping in `npc_NPC0x.glb` replaces the whole figure. */
const PORTRAIT_GLOW = 0.1

/** Pulls the warm studio-lit paintings toward the corridor's cold, low-key look and darkens
 * the cutout fringe so the edge reads as a silhouette rather than a sticker. */
function gradePortrait(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      vec3 portraitGrade(vec3 c) {
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, 0.7) * vec3(0.9, 0.97, 1.06);
        return c - 0.25 * c * c;
      }`,
    )
    .replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      diffuseColor.rgb = portraitGrade(diffuseColor.rgb)
        * mix(0.35, 1.0, smoothstep(0.02, 0.6, diffuseColor.a));`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      totalEmissiveRadiance = portraitGrade(totalEmissiveRadiance);`,
    )
}

function buildNpc(root: THREE.Group, anchor: NpcAnchor): NpcRig {
  const group = new THREE.Group()
  group.position.set(anchor.x, 0, anchor.z)
  group.rotation.y = anchor.yaw
  group.userData.interactableId = `npc:${anchor.npcId}`

  const placeholder = new THREE.Group()
  placeholder.name = `npc_${anchor.npcId}_portrait`
  group.add(placeholder)

  // Soft floor contact shadow grounding the full-height 2.5D figure on the terrazzo.
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.48, 24),
    new THREE.MeshBasicMaterial({
      map: floorShadowTexture(),
      transparent: true,
      depthWrite: false,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.008
  placeholder.add(shadow)

  const initialUrl = portraitFor(WORLD_CASE_ID, anchor.npcId, 'CALM')
  const initialMap = initialUrl ? portraitCutoutTexture(initialUrl) : null
  // Full-height grounded plane (width 0.75m, height 1.92m matching 512x1311 extended cutout):
  // shoes rest on y = 0.00m inside the contact shadow, waist ~0.92m, eyes ~1.63m (level with camera).
  const portraitMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: initialMap,
    emissive: 0xffffff,
    emissiveMap: initialMap,
    // Only a faint self-light floor so a suspect in a dead-tube gap is still findable;
    // the corridor's own lights do the rest.
    emissiveIntensity: PORTRAIT_GLOW,
    roughness: 0.85,
    metalness: 0,
    transparent: true,
    alphaTest: 0.02,
    side: THREE.DoubleSide,
  })
  portraitMat.onBeforeCompile = gradePortrait
  portraitMat.customProgramCacheKey = () => 'portrait-grade'
  const portraitGeo = new THREE.PlaneGeometry(0.75, 1.92)
  // Bent normals (up and toward the viewer) so ceiling tubes light the flat cutout like a body.
  const normals = portraitGeo.attributes.normal
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 0.55, 0.835)
  const portraitMesh = new THREE.Mesh(portraitGeo, portraitMat)
  portraitMesh.position.y = 0.96
  portraitMesh.renderOrder = 2
  placeholder.add(portraitMesh)

  root.add(group)
  const rig: NpcRig = {
    anchor,
    group,
    placeholder,
    portraitMesh,
    portraitMat,
    portraitUrl: initialUrl,
    yaw: anchor.yaw,
    box: {
      min: { x: anchor.x - 0.36, y: 0, z: anchor.z - 0.36 },
      max: { x: anchor.x + 0.36, y: 1.82, z: anchor.z + 0.36 },
    },
    setPortrait(url, dimmed) {
      if (url && url !== rig.portraitUrl) {
        const nextMap = portraitCutoutTexture(url)
        portraitMat.map = nextMap
        portraitMat.emissiveMap = nextMap
        portraitMat.needsUpdate = true
        rig.portraitUrl = url
      }
      portraitMat.color.setHex(dimmed ? 0x8590a2 : 0xffffff)
      portraitMat.emissiveIntensity = dimmed ? PORTRAIT_GLOW / 2 : PORTRAIT_GLOW
    },
  }
  return rig
}

// ---------------------------------------------------------------- lights

function buildLights(root: THREE.Group) {
  // Low cold ambient: contrast comes from the corridor's pools of fluorescent light, not fill.
  root.add(new THREE.HemisphereLight(0x3e5470, 0x0b0e13, 0.75))
  // Corridor ceiling: twin-tube fluorescent fittings, some dead tonight, one stuttering.
  const housing = mat(0x23272c, 0.45, 0.4)
  const lit = mat(0xeaf6ff, 0.3, 0, 0xd6ecff, 3.2)
  const dead = mat(0x7c868f, 0.35)
  const flickerTube = new THREE.MeshStandardMaterial({
    color: 0xeaf6ff,
    roughness: 0.3,
    emissive: 0xd6ecff,
    emissiveIntensity: 3.2,
  })
  let flicker: THREE.SpotLight | undefined
  for (const x of [-9, -6, -3, 0, 3, 6, 9]) {
    const state = x === 3 ? 'flicker' : x === -3 || x === 9 ? 'dead' : 'lit'
    box(root, housing, 1.3, 0.05, 0.3, x, CEILING - 0.05, 0)
    for (const z of [-0.07, 0.07]) {
      const tube = cyl(
        root,
        state === 'flicker' ? flickerTube : state === 'dead' ? dead : lit,
        0.024,
        1.18,
        0,
        0,
        0,
        10,
      )
      tube.rotation.z = Math.PI / 2
      tube.position.set(x, CEILING - 0.08, z)
      tube.castShadow = false
    }
    if (state === 'dead') continue
    const light = spot(root, 0xcfe6ff, 26, [x, CEILING - 0.1, 0], [x, 0, 0], 1.0, 8, x === -6)
    if (state === 'flicker') flicker = light
  }
  // S01: balanced desk lamp (soft shadow without blowing out paper) + moonlit grille & room fill.
  spot(root, 0xffb870, 7.2, [-6.2, 1.24, -7.45], [-5.4, 0.72, -7.0], 1.18, 7.5, true)
  point(root, 0x6d8fbf, 3.6, [-1.4, 1.8, -5.6], 6.5)
  point(root, 0x9aa8c0, 4.2, [-5.4, 2.85, -5.2], 9)
  // S02: reading lamp over the counter, copier standby glow and soft fill.
  point(root, 0xffc27a, 4.2, [-4.6, 1.65, 5.3], 6.5)
  const copier = point(root, 0x4dff9a, 1.8, [-8.9, 1.2, 8.4], 4)
  point(root, 0x8fa0b5, 3.6, [-5.4, 2.85, 6.6], 9)
  // S03: cool server room light and one warm work lamp at the far desk.
  point(root, 0x5c94ff, 4.4, [2.5, 2.7, -6.5], 8.5)
  point(root, 0x5c94ff, 3.6, [7.2, 2.7, -5.8], 8.5)
  point(root, 0xffc27a, 3.4, [9.3, 1.35, -8.9], 5)
  // S04: pulsing red alarm, duty desk lamp and industrial room fill.
  const alarm = point(root, 0xff2a20, 4.8, [9.3, 3.0, 2.8], 10)
  const dome = new THREE.MeshStandardMaterial({
    color: 0x400606,
    emissive: 0xff2a20,
    emissiveIntensity: 3,
    roughness: 0.3,
  })
  const domeMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    dome,
  )
  domeMesh.rotation.x = Math.PI
  domeMesh.position.set(9.5, CEILING, 2.6)
  root.add(domeMesh)
  point(root, 0xffb15c, 3.8, [1.8, 1.35, 6.7], 6)
  point(root, 0x8f99a8, 3.6, [5.4, 2.85, 6.2], 8.5)
  // Cold window light on the lounge.
  point(root, 0x7f9fd0, 3.6, [-10.2, 2.2, 0], 7.5)
  // Faint cold top light over each suspect, matching the tubes, so nobody vanishes in a gap.
  for (const n of NPCS)
    point(
      root,
      0xb4cbe6,
      1.2,
      [n.x + Math.sin(n.yaw) * 0.45, 2.7, n.z + Math.cos(n.yaw) * 0.45],
      3.8,
    )
  return { flicker: { light: flicker!, tube: flickerTube }, alarm: { light: alarm, dome }, copier }
}

// ---------------------------------------------------------------- entry point

/** Everything static for the floor. Labels are door-plate names only. */
export function buildWorld(roomLabels: Record<string, string>): BuiltWorld {
  books = []
  const root = new THREE.Group()
  const occluders: Box3[] = []
  const props = new Map<string, PropRig>()
  buildShell(root, occluders)
  const window = buildWindow(root)
  buildHall(root)
  buildS01(root, props)
  buildS02(root, props)
  buildS03(root, props)
  buildS04(root, props)

  const bookMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.85 }),
    books.length,
  )
  books.forEach((b, i) => {
    bookMesh.setMatrixAt(i, b.m)
    bookMesh.setColorAt(i, b.c)
  })
  bookMesh.castShadow = bookMesh.receiveShadow = true
  root.add(bookMesh)

  const doors = new Map(
    DOORS.map((d) => [d.sceneId, buildDoor(root, d, roomLabels[d.sceneId] ?? '')]),
  )
  const npcs = new Map(NPCS.map((n) => [n.npcId, buildNpc(root, n)]))
  const lights = buildLights(root)
  // Every prop must have been modelled; a missing one would be an invisible target.
  for (const p of PROPS) if (!props.has(p.actionId)) throw new Error(`no model for ${p.actionId}`)
  return {
    root,
    props,
    doors,
    npcs,
    occluders,
    flicker: lights.flicker,
    alarm: lights.alarm,
    copier: lights.copier,
    lightning: { light: window.light, sky: window.sky },
    rain: window.rain,
    glass: window.glass,
  }
}

export function disposeWorld(world: BuiltWorld) {
  world.root.traverse((node) => {
    const mesh = node as THREE.Mesh
    mesh.geometry?.dispose()
    for (const m of [mesh.material ?? []].flat()) m.dispose()
  })
  for (const m of matCache.values()) m.dispose()
  matCache.clear()
  world.glass.dispose()
}
