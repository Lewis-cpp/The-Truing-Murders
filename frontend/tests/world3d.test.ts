// v3.0 3D floor core: layout, collision sliding, forgiving aim, the mouse arbiter.
import { describe, expect, it } from 'vitest'
import {
  DOORS,
  DOOR_WIDTH,
  FURNITURE,
  HALL,
  NPCS,
  PLAYER_RADIUS,
  PROPS,
  ROOMS,
  SPAWN,
  WORLD_CASE_ID,
  doorRect,
  inRect,
  moveWithCollision,
  rainProximity,
  regionAt,
  staticColliders,
  surfaceAt,
  type Box3,
} from '../src/world3d/floorplan'
import { MAX_ASSIST, assistMargin, pickTarget, rayBox } from '../src/world3d/interactionTargeting'
import { MODEL_SLOTS } from '../src/world3d/assetRegistry'
import {
  MAX_LOOK_DELTA,
  createLookFilter,
  createPointerCapture,
  filterLook,
} from '../src/world3d/pointerCapture'
import { angleDelta, isTypingTarget } from '../src/world3d/controller'

const box = (x: number, y: number, z: number, s = 0.2): Box3 => ({
  min: { x: x - s / 2, y: y - s / 2, z: z - s / 2 },
  max: { x: x + s / 2, y: y + s / 2, z: z + s / 2 },
})

/** Walks in small steps like the frame loop does. */
function walk(
  from: { x: number; z: number },
  dx: number,
  dz: number,
  colliders = staticColliders(),
) {
  let pos = from
  for (let i = 0; i < 60; i++)
    pos = moveWithCollision(pos, dx / 60, dz / 60, PLAYER_RADIUS, colliders)
  return pos
}

describe('floorplan', () => {
  it('pins the 3D floor to case_001 only', () => {
    expect(WORLD_CASE_ID).toBe('case_001')
  })

  it('places twelve props, six of each kind, inside their own rooms', () => {
    expect(PROPS.map((p) => p.actionId)).toEqual(
      Array.from({ length: 12 }, (_, i) => `A${String(i + 1).padStart(2, '0')}`),
    )
    expect(PROPS.filter((p) => p.kind === 'device').map((p) => p.actionId)).toEqual([
      'A01',
      'A06',
      'A07',
      'A08',
      'A11',
      'A12',
    ])
    for (const prop of PROPS) {
      const room = ROOMS.find((r) => r.id === prop.sceneId)!
      expect(inRect(room.rect, prop.at.x, prop.at.z), prop.actionId).toBe(true)
      expect(prop.steps.length).toBeGreaterThan(0)
    }
  })

  it('detects regions and floor surfaces', () => {
    expect(regionAt(SPAWN.x, SPAWN.z)).toBe('S01')
    expect(regionAt(0, 0)).toBe('HALL')
    expect(regionAt(5, 5)).toBe('S04')
    expect(surfaceAt(SPAWN.x, SPAWN.z)).toBe('carpet')
    expect(surfaceAt(0, 0)).toBe('terrazzo')
  })

  it('keeps people in the hall and every spot reachable from a clear floor', () => {
    for (const n of NPCS) expect(inRect(HALL, n.x, n.z), n.npcId).toBe(true)
    const colliders = staticColliders()
    for (const room of ROOMS) {
      const hit = colliders.some((c) =>
        inRect(
          {
            ...c,
            minX: c.minX - PLAYER_RADIUS,
            maxX: c.maxX + PLAYER_RADIUS,
            minZ: c.minZ - PLAYER_RADIUS,
            maxZ: c.maxZ + PLAYER_RADIUS,
          },
          room.entry.x,
          room.entry.z,
        ),
      )
      expect(hit, `${room.id} entry is blocked`).toBe(false)
    }
    for (const f of FURNITURE) expect(f.height).toBeGreaterThan(0)
  })

  it('slides along a wall instead of stopping dead', () => {
    // Walking diagonally into the hall's north wall keeps the sideways part of the motion.
    const end = walk({ x: 0, z: 0 }, 1.5, -4)
    expect(end.z).toBeGreaterThan(HALL.minZ)
    expect(end.x).toBeCloseTo(1.5, 1)
  })

  it('walks through an open door gap and is stopped by a closed one', () => {
    const door = DOORS.find((d) => d.sceneId === 'S02')!
    const start = { x: door.x, z: 0 }
    const open = walk(start, 0, 3)
    expect(regionAt(open.x, open.z)).toBe('S02')
    const closed = walk(start, 0, 3, [...staticColliders(), doorRect(door)])
    expect(regionAt(closed.x, closed.z)).toBe('HALL')
    expect(DOOR_WIDTH).toBeGreaterThan(PLAYER_RADIUS * 2 + 0.4)
  })

  it('does not tunnel through a thin wall on a long frame', () => {
    const end = moveWithCollision({ x: 0, z: 0 }, 0, -6, PLAYER_RADIUS, staticColliders())
    expect(end.z).toBeGreaterThan(HALL.minZ)
  })

  it('blocks walking through the S02 desk and gives props realistic slot heights', () => {
    const end = walk({ x: -7.6, z: 4.8 }, 0, -2)
    expect(end.z).toBeGreaterThan(3.9)
    expect(MODEL_SLOTS.prop_A04.targetHeight).toBeGreaterThan(MODEL_SLOTS.prop_A02.targetHeight)
  })

  it('makes the rain louder by the window and muffled in sealed rooms', () => {
    expect(rainProximity(-10.5, 0)).toBeGreaterThan(rainProximity(0, 0))
    expect(rainProximity(9, 8)).toBeLessThan(rainProximity(-5, -5))
  })
})

describe('interaction targeting', () => {
  const eye = { x: 0, y: 1.6, z: 0 }
  const north = { x: 0, y: 0, z: -1 }

  it('hits a box straight on and misses one behind the eye', () => {
    expect(rayBox(eye, north, box(0, 1.6, -2))?.[0]).toBeCloseTo(1.9)
    expect(rayBox(eye, north, box(0, 1.6, 2))).toBeNull()
  })

  it('helps small things more, never beyond the cap', () => {
    expect(assistMargin(box(0, 0, 0, 0.05))).toBeGreaterThan(assistMargin(box(0, 0, 0, 0.8)))
    expect(assistMargin(box(0, 0, 0, 0.001))).toBeLessThanOrEqual(MAX_ASSIST)
  })

  it('picks a near miss within the assist margin, not beyond it', () => {
    const small = [{ id: 'weight', box: box(0.1, 1.6, -1.5, 0.08) }]
    expect(pickTarget(eye, north, small, [])?.id).toBe('weight')
    const far = [{ id: 'weight', box: box(0.4, 1.6, -1.5, 0.08) }]
    expect(pickTarget(eye, north, far, [])).toBeNull()
  })

  it('prefers an exact hit over an assisted one and ignores things out of reach', () => {
    const targets = [
      { id: 'beside', box: box(0.12, 1.6, -1, 0.1) },
      { id: 'dead-on', box: box(0, 1.6, -2, 0.3) },
      { id: 'too-far', box: box(0, 1.6, -9, 1) },
    ]
    expect(pickTarget(eye, north, targets, [])?.id).toBe('dead-on')
    expect(pickTarget(eye, north, [targets[2]], [])).toBeNull()
  })

  it('never picks through a wall', () => {
    const wall = { min: { x: -2, y: 0, z: -1.1 }, max: { x: 2, y: 3, z: -0.9 } }
    expect(pickTarget(eye, north, [{ id: 'behind', box: box(0, 1.6, -2) }], [wall])).toBeNull()
  })

  it('prefers a clearly closer prop over a higher-priority person behind it', () => {
    const targets = [
      { id: 'prop:A02', box: box(0, 1.6, -1.2, 0.3), priority: 1 },
      { id: 'npc:NPC01', box: box(0, 1.6, -2.6, 0.6), priority: 2 },
    ]
    expect(pickTarget(eye, north, targets, [])?.id).toBe('prop:A02')
  })
})

describe('pointer capture', () => {
  it('frees the mouse only when every holder has released', () => {
    const capture = createPointerCapture()
    const events: boolean[] = []
    capture.onChange((free) => events.push(free))
    const a = capture.acquire('dossier')
    const b = capture.acquire('inspect')
    expect(capture.free).toBe(false)
    expect(capture.reasons()).toEqual(['dossier', 'inspect'])
    capture.release(a)
    capture.release(a)
    expect(capture.free).toBe(false)
    capture.release(b)
    expect(capture.free).toBe(true)
    expect(events).toEqual([false, true])
  })

  it('drops the first delta after locking and clamps spikes', () => {
    const filter = createLookFilter()
    expect(filterLook(filter, 300, 0)).toEqual([0, 0])
    expect(filterLook(filter, 600, -600)).toEqual([MAX_LOOK_DELTA, -MAX_LOOK_DELTA])
    expect(filterLook(filter, 3, 4)).toEqual([3, 4])
  })
})

describe('controller helpers', () => {
  it('turns the short way round', () => {
    expect(angleDelta(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2)
  })

  it('leaves typing alone', () => {
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true)
    expect(isTypingTarget(document.createElement('button'))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})
