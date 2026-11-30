// First-person walking: capsule collision that slides along walls, two look modes (Pointer
// Lock, or drag with the left button while the cursor is free), per-frame smoothing toward
// the accumulated look target, a gentle head bob and a camera push-in for inspections.
import * as THREE from 'three'
import { EYE_HEIGHT, PLAYER_RADIUS, moveWithCollision, type Rect } from './floorplan'
import { createLookFilter, filterLook } from './pointerCapture'

const WALK = 2.6
const BRISK = 4.2
const BASE_SENSITIVITY = 0.0022
const PITCH_LIMIT = 1.35
const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
}

/** Typing in a field never walks the player around. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable === true
}

/** Shortest signed angle from a to b. */
export function angleDelta(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a))
}

export class FirstPersonController {
  x = 0
  z = 0
  yaw = 0
  pitch = -0.05
  targetYaw = 0
  targetPitch = -0.05
  sensitivity = 1
  enabled = true
  reducedMotion = false
  /** Distance walked this frame, for footsteps. */
  moved = 0
  private vx = 0
  private vz = 0
  private bob = 0
  private keys = new Set<string>()
  private filter = createLookFilter()
  private focusPoint: THREE.Vector3 | null = null
  private focusBlend = 0
  private readonly baseQuat = new THREE.Quaternion()
  private readonly focusQuat = new THREE.Quaternion()
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ')
  private readonly m = new THREE.Matrix4()

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  teleport(x: number, z: number, yaw: number) {
    this.x = x
    this.z = z
    this.yaw = this.targetYaw = yaw
    this.pitch = this.targetPitch = -0.05
    this.vx = this.vz = 0
  }

  /** A raw mouse delta in pixels, from Pointer Lock or a drag. */
  look(dx: number, dy: number) {
    const [fx, fy] = filterLook(this.filter, dx, dy)
    const k = BASE_SENSITIVITY * this.sensitivity
    this.targetYaw -= fx * k
    this.targetPitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.targetPitch - fy * k))
  }

  /** The next delta after (re)locking or starting a drag is a jump; drop it. */
  resetLook() {
    this.filter.skipNext = true
  }

  keyDown(code: string) {
    if (code in MOVE_KEYS || code.startsWith('Shift')) this.keys.add(code)
    return code in MOVE_KEYS
  }

  keyUp(code: string) {
    this.keys.delete(code)
  }

  clearKeys() {
    this.keys.clear()
  }

  focus(point: THREE.Vector3) {
    this.focusPoint = point.clone()
  }

  clearFocus() {
    this.focusPoint = null
  }

  get focused() {
    return this.focusPoint !== null
  }

  update(dt: number, colliders: Rect[]) {
    let ix = 0
    let iz = 0
    if (this.enabled && !this.focusPoint)
      for (const code of this.keys) {
        const dir = MOVE_KEYS[code]
        if (dir) {
          ix += dir[0]
          iz += dir[1]
        }
      }
    const len = Math.hypot(ix, iz)
    const speed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? BRISK : WALK
    // Input is relative to where the player looks; yaw 0 faces -z.
    const sin = Math.sin(this.yaw)
    const cos = Math.cos(this.yaw)
    const wx = len ? ((ix * cos + iz * sin) / len) * speed : 0
    const wz = len ? ((-ix * sin + iz * cos) / len) * speed : 0
    const ease = 1 - Math.exp(-dt * 10)
    this.vx += (wx - this.vx) * ease
    this.vz += (wz - this.vz) * ease
    const before = { x: this.x, z: this.z }
    const next = moveWithCollision(before, this.vx * dt, this.vz * dt, PLAYER_RADIUS, colliders)
    this.x = next.x
    this.z = next.z
    this.moved = Math.hypot(next.x - before.x, next.z - before.z)

    const lookEase = 1 - Math.exp(-dt * 22)
    this.yaw += angleDelta(this.yaw, this.targetYaw) * lookEase
    this.pitch += (this.targetPitch - this.pitch) * lookEase
    this.bob += this.moved * 8.5
    const bobY = this.reducedMotion
      ? 0
      : Math.sin(this.bob) * 0.022 * Math.min(1, this.moved / (dt * WALK || 1))

    const blendTo = this.focusPoint ? 1 : 0
    this.focusBlend = this.reducedMotion
      ? blendTo
      : this.focusBlend + (blendTo - this.focusBlend) * (1 - Math.exp(-dt * 6))

    const cam = this.camera
    cam.position.set(this.x, EYE_HEIGHT + bobY, this.z)
    this.euler.set(this.pitch, this.yaw, 0)
    this.baseQuat.setFromEuler(this.euler)
    if (this.focusPoint || this.focusBlend > 0.001) {
      const point = this.focusPoint ?? this.lastFocus
      this.lastFocus.copy(point)
      const push = cam.position.clone().lerp(point, 0.4)
      this.m.lookAt(push, point, cam.up)
      this.focusQuat.setFromRotationMatrix(this.m)
      cam.position.lerp(push, this.focusBlend)
      cam.quaternion.slerpQuaternions(this.baseQuat, this.focusQuat, this.focusBlend)
    } else {
      cam.quaternion.copy(this.baseQuat)
    }
  }

  private readonly lastFocus = new THREE.Vector3()
}
