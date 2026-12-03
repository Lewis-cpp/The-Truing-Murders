// Forgiving aim, after Anchor's interaction_targeting: every target is an axis-aligned box
// grown by a size-dependent assist margin, so a paperweight is as easy to pick as a door,
// and a target behind a wall or a closed door never wins.
import type { Box3, Vec3 } from './floorplan'

export interface Target {
  id: string
  box: Box3
  /** Higher wins between equally good hits (people over the furniture behind them). */
  priority?: number
  maxDistance?: number
}

export interface Pick {
  id: string
  distance: number
  /** 0 for an exact hit; otherwise how far the ray passed beside the real box. */
  offset: number
}

export const MAX_ASSIST = 0.18
export const DEPTH_TIE_METERS = 0.25

/** Small things get more help than big ones; the margin never exceeds MAX_ASSIST. */
export function assistMargin(box: Box3): number {
  const smallest = Math.min(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z)
  return Math.max(0.05, Math.min(MAX_ASSIST, MAX_ASSIST - 0.25 * smallest))
}

export function grow(box: Box3, m: number): Box3 {
  return {
    min: { x: box.min.x - m, y: box.min.y - m, z: box.min.z - m },
    max: { x: box.max.x + m, y: box.max.y + m, z: box.max.z + m },
  }
}

/** Slab test: [enter, exit] distances along a normalised ray, or null on a miss. */
export function rayBox(origin: Vec3, dir: Vec3, box: Box3): [number, number] | null {
  let enter = 0
  let exit = Infinity
  for (const axis of ['x', 'y', 'z'] as const) {
    const o = origin[axis]
    const d = dir[axis]
    const lo = box.min[axis]
    const hi = box.max[axis]
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return null
      continue
    }
    let t0 = (lo - o) / d
    let t1 = (hi - o) / d
    if (t0 > t1) [t0, t1] = [t1, t0]
    enter = Math.max(enter, t0)
    exit = Math.min(exit, t1)
    if (enter > exit) return null
  }
  return [enter, exit]
}

function clampToBox(p: Vec3, box: Box3): Vec3 {
  return {
    x: Math.max(box.min.x, Math.min(p.x, box.max.x)),
    y: Math.max(box.min.y, Math.min(p.y, box.max.y)),
    z: Math.max(box.min.z, Math.min(p.z, box.max.z)),
  }
}

function along(origin: Vec3, dir: Vec3, t: number): Vec3 {
  return { x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t }
}

/** The best target along the ray, or null. `occluders` are walls and closed doors. */
export function pickTarget(
  origin: Vec3,
  dir: Vec3,
  targets: Target[],
  occluders: Box3[],
  maxDistance = 3.2,
): Pick | null {
  const picks: (Pick & { priority: number })[] = []
  for (const target of targets) {
    const exact = rayBox(origin, dir, target.box)
    const hit = exact ?? rayBox(origin, dir, grow(target.box, assistMargin(target.box)))
    if (!hit) continue
    const [enter, exit] = hit
    if (enter > (target.maxDistance ?? maxDistance)) continue
    let offset = 0
    if (!exact) {
      const mid = along(origin, dir, (enter + exit) / 2)
      const near = clampToBox(mid, target.box)
      offset = Math.hypot(mid.x - near.x, mid.y - near.y, mid.z - near.z)
    }
    // Something solid between the eye and the target hides it.
    const blocked = occluders.some((box) => {
      const t = rayBox(origin, dir, box)
      return t !== null && t[0] < enter - 0.02
    })
    if (blocked) continue
    picks.push({ id: target.id, distance: enter, offset, priority: target.priority ?? 0 })
  }
  picks.sort((a, b) => {
    if (a.offset !== b.offset) return a.offset - b.offset
    // A clearly closer hit wins over a higher-priority target behind it (Anchor's depth tie).
    if (Math.abs(a.distance - b.distance) > DEPTH_TIE_METERS) return a.distance - b.distance
    return b.priority - a.priority || a.distance - b.distance
  })
  const best = picks[0]
  return best ? { id: best.id, distance: best.distance, offset: best.offset } : null
}
