// Three.js scene controller: owns the WebGL renderer, the built floor, the player and the
// frame loop. It knows nothing about the game rules; the Vue host tells it which rooms are
// open and who is present, and hears back what the player aims at, walks into and uses.
import * as THREE from 'three'
import { portraitFor } from '../assets/stageManifest'
import { useAudio } from '../composables/useAudio'
import { FirstPersonController, angleDelta, isTypingTarget } from './controller'
import {
  DOOR_HEIGHT,
  DOOR_WIDTH,
  PROPS,
  ROOMS,
  SPAWN,
  WORLD_CASE_ID,
  doorRect,
  rainProximity,
  regionAt,
  staticColliders,
  surfaceAt,
  type Box3,
  type RegionId,
} from './floorplan'
import { pickTarget, type Target } from './interactionTargeting'
import type { PointerCapture } from './pointerCapture'
import { createPostPipeline, type PostPipeline, type Quality } from './postProcess'
import { createStepper, playCue } from './spatialAudio'
import { buildWorld, disposeWorld, type BuiltWorld } from './sceneBuilders'
import { disposeTextures } from './textures'
import { fillSlot } from './assetRegistry'

export type EngineMode = 'orbit' | 'explore'

export interface EngineCallbacks {
  onTarget(id: string | null): void
  onRegion(region: RegionId): void
  onInteract(id: string): void
  onPose(x: number, z: number, yaw: number): void
  onLockChange(locked: boolean): void
  /** The player walked up to a door that is still locked (or pushed against it). */
  onLockedDoor(sceneId: string): void
  /** Cinematic quality has run below a playable frame rate for a few seconds. */
  onLowFps(silent?: boolean): void
  /** The browser reclaimed the WebGL context; 3D rendering is paused until restored. */
  onContextLost?(): void
  /** The WebGL context was restored and 3D rendering has resumed. */
  onContextRestored?(): void
}

export interface NpcSyncState {
  npcId: string
  displayState: string
}

export interface ActionSyncState {
  actionId: string
  enabled: boolean
  completed: boolean
}

export interface EngineOptions {
  quality: Quality
  sensitivity: number
  flashlight: boolean
  reducedMotion: boolean
  capture: PointerCapture
  roomLabels: Record<string, string>
}

// People notice you when you walk up to them, even if the crosshair is elsewhere.
const NPC_NEAR = 2.8
const ALWAYS_OPEN = 'D_S01'
const LOW_FPS = 24

export class InstituteEngine {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(68, 1, 0.05, 60)
  private controller!: FirstPersonController
  private world!: BuiltWorld
  private post!: PostPipeline
  private torch!: THREE.SpotLight
  private torchAim = new THREE.Vector3()
  private timer = new THREE.Timer()
  private frame = 0
  private mode: EngineMode = 'orbit'
  private inputEnabled = true
  private locked = false
  private target: string | null = null
  private region: RegionId | null = null
  private poseTimer = 0
  private rainTimer = 0
  private nextFlash = 4
  private flashAt = -10
  private openScenes = new Set<string>()
  /** Rooms the player has teleported into; their doors stay usable regardless of story gating. */
  private visitedByTeleport = new Set<string>()
  private present = new Set<string>()
  private warnedDoor: string | null = null
  private fps = 60
  private slowFor = 0
  private lowFpsReported = false
  private halfRes = false
  private mouse: THREE.Vector2 | null = null
  private drag: { x: number; y: number; moved: number } | null = null
  private raycaster = new THREE.Raycaster()
  private step = createStepper()
  private statics = staticColliders()
  private targets: Target[] = []
  private disposers: (() => void)[] = []
  private disposed = false
  private contextLost = false
  private readonly tmpOrigin = new THREE.Vector3()
  private readonly tmpDir = new THREE.Vector3()
  private readonly tmpRight = new THREE.Vector3()
  private readonly tmpAim = new THREE.Vector3()
  private readonly tmpOffset = new THREE.Vector3(0, -0.18, 0)

  constructor(
    private canvas: HTMLCanvasElement,
    private callbacks: EngineCallbacks,
    private options: EngineOptions,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    })
    const gl = this.renderer.getContext()
    if (!gl) {
      this.renderer.dispose()
      throw new Error('WebGL context unavailable')
    }
    try {
      this.configureRenderer()
      this.scene.background = new THREE.Color(0x05080c)
      this.scene.fog = new THREE.FogExp2(0x091018, 0.032)

      this.world = buildWorld(options.roomLabels)
      this.scene.add(this.world.root)
      this.scene.add(this.camera)
      this.controller = new FirstPersonController(this.camera)
      this.controller.sensitivity = options.sensitivity
      this.controller.reducedMotion = options.reducedMotion
      this.controller.teleport(SPAWN.x, SPAWN.z, SPAWN.yaw)

      this.torch = new THREE.SpotLight(0xe4eef8, 16, 16, 0.55, 0.75, 1.6)
      this.torch.castShadow = true
      this.torch.shadow.mapSize.set(1024, 1024)
      this.torch.shadow.bias = -0.0008
      this.torch.shadow.radius = 4
      this.scene.add(this.torch, this.torch.target)
      this.torch.visible = options.flashlight

      this.targets = [
        ...PROPS.map((p) => ({
          id: `prop:${p.actionId}`,
          box: {
            min: { x: p.at.x - p.size.x / 2, y: p.at.y - p.size.y / 2, z: p.at.z - p.size.z / 2 },
            max: { x: p.at.x + p.size.x / 2, y: p.at.y + p.size.y / 2, z: p.at.z + p.size.z / 2 },
          },
          priority: 1,
        })),
        ...[...this.world.npcs.values()].map((n) => ({
          id: `npc:${n.anchor.npcId}`,
          box: n.box,
          priority: 2,
          maxDistance: 3.6,
        })),
        ...[...this.world.doors.values()].map((d) => ({
          id: `door:${d.spec.sceneId}`,
          box: d.box,
          maxDistance: 3,
        })),
      ]
      for (const [id, rig] of this.world.props) {
        const p = PROPS.find((item) => item.actionId === id)
        const anchor = p ? { x: p.at.x, y: p.at.y - p.size.y / 2, z: p.at.z } : undefined
        void fillSlot(
          `prop_${id}`,
          rig.holder,
          rig.placeholder,
          `prop:${id}`,
          anchor,
          () => this.disposed,
        )
      }
      for (const [id, rig] of this.world.npcs)
        void fillSlot(
          `npc_${id}`,
          rig.group,
          rig.placeholder,
          `npc:${id}`,
          undefined,
          () => this.disposed,
        )

      this.world.doors.get('S01')!.open = this.world.doors.get('S01')!.target = 1
      const initiallyLost = Boolean(gl.isContextLost?.())
      // No GPU (a software rasteriser): start light without clobbering saved GPU preferences.
      if (!initiallyLost) {
        const info = gl.getExtension('WEBGL_debug_renderer_info')
        const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
        if (/swiftshader|llvmpipe|software/i.test(gpu)) {
          this.halfRes = this.lowFpsReported = true
          const alreadyPerf = this.options.quality === 'performance'
          this.options.quality = 'performance'
          if (!alreadyPerf) queueMicrotask(() => this.callbacks.onLowFps(true))
        }
      }
      this.post = this.applyQuality(this.options.quality)
      this.timer.connect(document)
      this.listen()
      if (initiallyLost) {
        this.contextLost = true
        queueMicrotask(() => {
          if (!this.disposed && this.contextLost) this.callbacks.onContextLost?.()
        })
      } else {
        this.resize()
        this.loop()
      }
    } catch (err) {
      this.dispose()
      throw err
    }
  }

  get isContextLost(): boolean {
    return this.contextLost
  }

  // ------------------------------------------------------------ host API

  /** Syncs open doors, suspect portraits and uninvestigated clue cues; returns newly unlocked rooms. */
  sync(openScenes: string[], npcs: NpcSyncState[], actions: ActionSyncState[] = []): string[] {
    const fresh = openScenes.filter((id) => !this.openScenes.has(id))
    const first = this.openScenes.size === 0
    this.openScenes = new Set(openScenes)
    this.present = new Set(npcs.map((n) => n.npcId))
    for (const [sceneId, door] of this.world.doors) {
      door.unlocked = this.openScenes.has(sceneId) || this.visitedByTeleport.has(sceneId)
      door.led.emissive.setHex(door.unlocked ? 0x2bff6a : 0xff2a1a)
      // The archive door is never shut; any other locked door closes.
      if (door.spec.id === ALWAYS_OPEN) door.target = 1
      else if (!door.unlocked) door.target = 0
    }
    const npcStateMap = new Map(npcs.map((n) => [n.npcId, n.displayState]))
    for (const [id, rig] of this.world.npcs) {
      const state = npcStateMap.get(id)
      rig.group.visible = state !== undefined
      if (state !== undefined) {
        rig.setPortrait(portraitFor(WORLD_CASE_ID, id, state))
      }
    }
    const actionMap = new Map(actions.map((a) => [a.actionId, a]))
    for (const [id, prop] of this.world.props) {
      const state = actionMap.get(id)
      prop.beacon.visible = Boolean(state && state.enabled && !state.completed)
    }
    if (!first && fresh.length) playCue('unlock')
    return first ? [] : fresh
  }

  /** A new game starts back at the spawn point with every door shut. */
  reset() {
    this.openScenes.clear()
    this.visitedByTeleport.clear()
    // The archive is the crime scene the player starts in; its door is never shut.
    for (const door of this.world.doors.values())
      door.open = door.target = door.spec.id === ALWAYS_OPEN ? 1 : 0
    this.controller.clearFocus()
    this.controller.teleport(SPAWN.x, SPAWN.z, SPAWN.yaw)
  }

  setMode(mode: EngineMode) {
    if (mode === this.mode) return
    this.mode = mode
    if (mode === 'orbit') this.exitLock()
    this.torch.visible = mode === 'explore' && this.options.flashlight
  }

  setInputEnabled(enabled: boolean) {
    this.inputEnabled = enabled
    this.controller.enabled = enabled
    if (!enabled) {
      this.controller.clearKeys()
      this.drag = null
    }
  }

  setSensitivity(value: number) {
    this.controller.sensitivity = value
  }

  setFlashlight(on: boolean) {
    if (on !== this.options.flashlight) playCue('torch')
    this.options.flashlight = on
    this.torch.visible = on && this.mode === 'explore'
  }

  setQuality(quality: Quality) {
    if (quality === this.options.quality) return
    this.options.quality = quality
    // Switching back to cinematic restores full pixel ratio instead of staying stuck at halfRes.
    if (quality === 'cinematic') this.halfRes = false
    if (this.disposed || this.contextLost) return
    this.post.dispose()
    this.post = this.applyQuality(quality)
    this.resize()
  }

  /** Pushes an unlocked door open or pulls it shut. Returns false for a locked door. */
  toggleDoor(sceneId: string): boolean {
    const door = this.world.doors.get(sceneId)
    if (!door?.unlocked) {
      playCue('locked')
      return false
    }
    door.target = door.target ? 0 : 1
    playCue('doorOpen')
    return true
  }

  isDoorOpen(sceneId: string): boolean {
    return (this.world.doors.get(sceneId)?.target ?? 0) === 1
  }

  teleport(sceneId: string) {
    const room = ROOMS.find((r) => r.id === sceneId)
    if (!room) return
    this.visitedByTeleport.add(sceneId)
    const door = this.world.doors.get(sceneId)
    if (door) {
      door.unlocked = true
      door.open = door.target = 1
    }
    this.controller.clearFocus()
    this.controller.teleport(room.entry.x, room.entry.z, room.entry.yaw)
  }

  /** Pushes the camera in toward a prop being inspected or a person being questioned. */
  focus(targetId: string) {
    const prop = PROPS.find((p) => `prop:${p.actionId}` === targetId)
    if (prop) this.controller.focus(new THREE.Vector3(prop.at.x, prop.at.y, prop.at.z))
    const npc = this.world.npcs.get(targetId.replace('npc:', ''))
    if (npc && targetId.startsWith('npc:'))
      this.controller.focus(new THREE.Vector3(npc.anchor.x, 1.58, npc.anchor.z))
  }

  /** Acceptance-walk hooks (enabled by ?debug3d): stand somewhere, look at something. */
  debug() {
    const c = this.controller
    return {
      place: (x: number, z: number, yaw: number, pitch = -0.05) => {
        c.teleport(x, z, yaw)
        c.pitch = c.targetPitch = pitch
      },
      aimAt: (id: string) => {
        const t = this.targets.find((tg) => tg.id === id)
        if (!t) return false
        const cx = (t.box.min.x + t.box.max.x) / 2
        const cy = (t.box.min.y + t.box.max.y) / 2
        const cz = (t.box.min.z + t.box.max.z) / 2
        const dx = cx - c.x
        const dz = cz - c.z
        c.yaw = c.targetYaw = Math.atan2(-dx, -dz)
        c.pitch = c.targetPitch = Math.atan2(cy - 1.62, Math.hypot(dx, dz))
        return true
      },
      state: () => ({
        x: c.x,
        z: c.z,
        yaw: c.yaw,
        pitch: c.pitch,
        region: this.region,
        target: this.target,
        fps: Math.round(this.fps),
        contextLost: this.contextLost,
        doors: Object.fromEntries([...this.world.doors].map(([id, d]) => [id, d.open])),
      }),
    }
  }

  unfocus() {
    this.controller.clearFocus()
  }

  requestLock() {
    if (
      this.disposed ||
      this.contextLost ||
      this.mode !== 'explore' ||
      !this.inputEnabled ||
      !this.options.capture.free ||
      this.locked
    )
      return
    try {
      const request = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined
      // Headless or sandboxed browsers refuse; the free-cursor mode keeps everything usable.
      void request?.catch?.(() => undefined)
    } catch {
      // Same fallback as above.
    }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.timer.dispose()
    for (const off of this.disposers) off()
    this.disposers.length = 0
    this.exitLock()
    this.post?.dispose()
    if (this.world) disposeWorld(this.world)
    disposeTextures()
    this.renderer.dispose()
  }

  // ------------------------------------------------------------ internals

  private configureRenderer() {
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.1
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    // r187 folded PCFSoftShadowMap into PCFShadowMap; softness comes from shadow.radius.
    this.renderer.shadowMap.type = THREE.PCFShadowMap
  }

  private invalidateGpuResources() {
    this.scene.traverse((node) => {
      const light = node as THREE.Light & { shadow?: THREE.LightShadow }
      if (light.shadow) {
        if (light.shadow.map) {
          light.shadow.map.depthTexture?.dispose()
          light.shadow.map.depthTexture = null
          light.shadow.map.dispose()
          light.shadow.map = null
        }
        if (light.shadow.mapPass) {
          light.shadow.mapPass.dispose()
          light.shadow.mapPass = null
        }
        light.shadow.needsUpdate = true
      }
      const mesh = node as THREE.Mesh & {
        instanceMatrix?: THREE.InstancedBufferAttribute
        instanceColor?: THREE.InstancedBufferAttribute | null
      }
      if (mesh.instanceMatrix) mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      for (const m of [mesh.material ?? []].flat()) {
        m.needsUpdate = true
        const std = m as THREE.MeshStandardMaterial
        for (const tex of [std.map, std.bumpMap, std.roughnessMap, std.emissiveMap, std.alphaMap]) {
          if (tex) tex.needsUpdate = true
        }
      }
    })
  }

  private handleContextLost(e: Event) {
    e.preventDefault()
    if (this.disposed || this.contextLost) return
    this.contextLost = true
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.exitLock()
    if (this.locked) {
      this.locked = false
      this.callbacks.onLockChange(false)
    }
    this.controller.clearKeys()
    this.controller.resetLook()
    this.drag = null
    this.mouse = null
    if (this.target !== null) {
      this.target = null
      this.callbacks.onTarget(null)
    }
    this.callbacks.onContextLost?.()
  }

  private handleContextRestored() {
    if (this.disposed || !this.contextLost) return
    this.contextLost = false
    this.configureRenderer()
    this.invalidateGpuResources()
    this.post.dispose()
    this.post = this.applyQuality(this.options.quality)
    this.renderer.shadowMap.needsUpdate = true
    this.slowFor = 0
    this.timer.reset()
    this.resize()
    if (!this.frame) this.loop()
    this.callbacks.onContextRestored?.()
  }

  private applyQuality(quality: Quality): PostPipeline {
    const cinematic = quality === 'cinematic'
    this.renderer.setPixelRatio(
      this.halfRes ? 0.5 : Math.min(window.devicePixelRatio || 1, cinematic ? 1.75 : 1),
    )
    if (this.renderer.shadowMap.enabled !== cinematic) {
      this.renderer.shadowMap.enabled = cinematic
      // Materials compile shadow code in or out; they must rebuild after the switch.
      this.scene.traverse((node) => {
        const mesh = node as THREE.Mesh
        for (const m of [mesh.material ?? []].flat()) m.needsUpdate = true
      })
    }
    return createPostPipeline(
      this.renderer,
      this.scene,
      this.camera,
      quality,
      this.options.reducedMotion,
    )
  }

  private exitLock() {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock?.()
  }

  private on<K extends keyof WindowEventMap>(
    target: Window | Document | HTMLElement,
    type: K | string,
    fn: (e: never) => void,
  ) {
    target.addEventListener(type, fn as EventListener)
    this.disposers.push(() => target.removeEventListener(type, fn as EventListener))
  }

  private listen() {
    const canvas = this.canvas
    this.on(canvas, 'webglcontextlost', (e: Event) => this.handleContextLost(e))
    this.on(canvas, 'webglcontextrestored', () => this.handleContextRestored())
    this.on(window, 'resize', () => this.resize())
    this.on(document, 'pointerlockchange', () => {
      this.locked = !this.contextLost && document.pointerLockElement === canvas
      this.controller.resetLook()
      this.callbacks.onLockChange(this.locked)
    })
    this.disposers.push(this.options.capture.onChange((free) => !free && this.exitLock()))
    this.on(document, 'mousemove', (e: MouseEvent) => {
      if (!this.contextLost && this.locked && this.inputEnabled)
        this.controller.look(e.movementX, e.movementY)
    })
    const updateMouse = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      if (!this.mouse) this.mouse = new THREE.Vector2()
      this.mouse.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      )
    }
    this.on(canvas, 'pointerdown', (e: PointerEvent) => {
      if (
        this.contextLost ||
        e.button !== 0 ||
        this.locked ||
        this.mode !== 'explore' ||
        !this.inputEnabled
      )
        return
      updateMouse(e)
      this.drag = { x: e.clientX, y: e.clientY, moved: 0 }
      this.controller.resetLook()
    })
    this.on(canvas, 'pointermove', (e: PointerEvent) => {
      if (this.contextLost) return
      updateMouse(e)
      if (!this.drag) return
      const dx = e.clientX - this.drag.x
      const dy = e.clientY - this.drag.y
      this.drag = { x: e.clientX, y: e.clientY, moved: this.drag.moved + Math.hypot(dx, dy) }
      this.controller.look(dx, dy)
    })
    this.on(canvas, 'pointerleave', () => (this.mouse = null))
    this.on(window, 'pointerup', (e: PointerEvent) => {
      const drag = this.drag
      this.drag = null
      if (this.contextLost || !drag || drag.moved > 6 || e.target !== canvas) return
      // Re-pick at tap position so touch taps (without prior hover) still hit props/people.
      updateMouse(e)
      const hit = this.computeTarget()
      if (hit !== this.target) {
        this.target = hit
        this.callbacks.onTarget(hit)
      }
      // A click, not a drag: use what is under the cursor, or step into look mode.
      if (this.target) this.callbacks.onInteract(this.target)
      else this.requestLock()
    })
    this.on(canvas, 'click', () => {
      if (!this.contextLost && this.locked && this.target && this.inputEnabled)
        this.callbacks.onInteract(this.target)
    })
    this.on(window, 'keydown', (e: KeyboardEvent) => {
      if (
        this.contextLost ||
        this.mode !== 'explore' ||
        !this.inputEnabled ||
        isTypingTarget(e.target) ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return
      if (
        this.controller.keyDown(e.code) &&
        e.code.startsWith('Arrow') &&
        e.target === document.body
      )
        e.preventDefault()
      if (e.code === 'KeyE' && !e.repeat && this.target) this.callbacks.onInteract(this.target)
    })
    this.on(window, 'keyup', (e: KeyboardEvent) => this.controller.keyUp(e.code))
    this.on(window, 'blur', () => this.controller.clearKeys())
  }

  private resize() {
    if (this.disposed || this.contextLost) return
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth || 1)
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight || 1)
    this.renderer.setSize(w, h, false)
    this.post.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  private colliders() {
    const doors = [...this.world.doors.values()]
      .filter((d) => d.open < 0.6)
      .map((d) => doorRect(d.spec))
    return [...this.statics, ...doors]
  }

  /** Swung-open leaves sit along the room side of the hinge, so they stay aimable. */
  private syncDoorTargets() {
    for (const tg of this.targets) {
      if (!tg.id.startsWith('door:')) continue
      const door = this.world.doors.get(tg.id.slice(5))!
      const { x, z } = door.spec
      const hinge = x - DOOR_WIDTH / 2 + 0.06
      const into = z < 0 ? -1 : 1
      tg.box =
        door.open > 0.6
          ? {
              min: { x: hinge - 0.08, y: 0, z: Math.min(z, z + into * (DOOR_WIDTH - 0.1)) },
              max: {
                x: hinge + 0.08,
                y: DOOR_HEIGHT,
                z: Math.max(z, z + into * (DOOR_WIDTH - 0.1)),
              },
            }
          : door.box
    }
  }

  private occluders(): Box3[] {
    const doors = [...this.world.doors.values()].filter((d) => d.open < 0.6).map((d) => d.box)
    return [...this.world.occluders, ...doors]
  }

  private loop = (now?: number) => {
    if (this.disposed || this.contextLost) {
      this.frame = 0
      return
    }
    this.frame = requestAnimationFrame(this.loop)
    this.timer.update(now)
    const raw = this.timer.getDelta()
    if (raw > 0) this.fps += (1 / raw - this.fps) * 0.05
    const dt = Math.min(0.05, raw)
    // Weak or software GPUs: first ask to drop to the performance tier, then, if it is
    // still slow, render at half resolution so the page itself stays responsive.
    if (!this.lowFpsReported || !this.halfRes) {
      this.slowFor = this.fps < LOW_FPS ? this.slowFor + raw : 0
      if (this.slowFor > 3) {
        this.slowFor = 0
        if (this.options.quality === 'cinematic' && !this.lowFpsReported) {
          this.lowFpsReported = true
          this.callbacks.onLowFps()
        } else if (this.options.quality === 'performance' && !this.halfRes) {
          this.halfRes = true
          this.renderer.setPixelRatio(0.5)
          this.resize()
        }
      }
    }
    const t = this.timer.getElapsed()
    const calm = this.options.reducedMotion
    if (this.mode === 'orbit') this.orbit(t)
    else this.explore(dt)
    this.animate(dt, t, calm)
    if (!this.renderer.getContext()?.isContextLost?.()) {
      this.post.render(t, this.flash(t, calm))
    }
  }

  private orbit(t: number) {
    const a = (this.options.reducedMotion ? 0.6 : t * 0.05) + 0.6
    this.camera.position.set(-5.6 + Math.sin(a) * 2.4, 1.85, -5.9 + Math.cos(a) * 1.4)
    this.camera.lookAt(-5.6, 0.95, -7.2)
  }

  private computeTarget(): string | null {
    const c = this.controller
    if (!this.inputEnabled || c.focused) return null
    if (this.locked || !this.mouse) {
      this.raycaster.set(
        this.camera.getWorldPosition(this.tmpOrigin),
        this.camera.getWorldDirection(this.tmpDir),
      )
    } else this.raycaster.setFromCamera(this.mouse, this.camera)
    const { origin, direction } = this.raycaster.ray
    this.syncDoorTargets()
    const live = this.targets.filter((tg) => {
      if (tg.id.startsWith('npc:')) return this.present.has(tg.id.slice(4))
      if (tg.id.startsWith('door:'))
        return this.world.doors.get(tg.id.slice(5))?.spec.id !== ALWAYS_OPEN
      return true
    })
    const pick = pickTarget(origin, direction, live, this.occluders())
    let id = pick?.id ?? null
    if (!id) {
      let best = NPC_NEAR
      for (const rig of this.world.npcs.values()) {
        const d = Math.hypot(rig.anchor.x - c.x, rig.anchor.z - c.z)
        // Only people in the same part of the floor: never through a wall.
        const sameRegion = regionAt(rig.anchor.x, rig.anchor.z) === this.region
        if (this.present.has(rig.anchor.npcId) && sameRegion && d < best) {
          best = d
          id = `npc:${rig.anchor.npcId}`
        }
      }
    }
    return id
  }

  private explore(dt: number) {
    const c = this.controller
    c.update(dt, this.colliders())
    if (c.moved > 0.0005) this.step(c.moved, surfaceAt(c.x, c.z))

    const region = regionAt(c.x, c.z)
    if (region !== this.region) {
      this.region = region
      this.callbacks.onRegion(region)
    }
    this.poseTimer -= dt
    if (this.poseTimer <= 0) {
      this.poseTimer = 0.1
      this.callbacks.onPose(c.x, c.z, c.yaw)
    }
    this.rainTimer -= dt
    if (this.rainTimer <= 0) {
      this.rainTimer = 0.25
      useAudio().setAmbientGain(rainProximity(c.x, c.z) * 1.4)
    }

    // Locked doors warn once when walked up to; open ones are pushed with [E].
    for (const door of this.world.doors.values()) {
      const d = Math.hypot(door.spec.x - c.x, door.spec.z - c.z)
      if (door.unlocked) continue
      if (d < 1.3 && this.warnedDoor !== door.spec.sceneId) {
        this.warnedDoor = door.spec.sceneId
        playCue('locked')
        this.callbacks.onLockedDoor(door.spec.sceneId)
      } else if (d > 2.6 && this.warnedDoor === door.spec.sceneId) this.warnedDoor = null
    }

    // Aim from the crosshair, or from the cursor while it is free over the canvas.
    const id = this.computeTarget()
    if (id !== this.target) {
      this.target = id
      this.callbacks.onTarget(id)
    }

    // The torch trails the view a little, like a hand-held light.
    const cam = this.camera
    const fwd = cam.getWorldDirection(this.tmpDir)
    const right = this.tmpRight.crossVectors(fwd, cam.up).normalize()
    this.torch.position.copy(cam.position).addScaledVector(right, 0.22).add(this.tmpOffset)
    this.tmpAim.copy(cam.position).addScaledVector(fwd, 6)
    this.torchAim.lerp(this.tmpAim, this.options.reducedMotion ? 1 : 1 - Math.exp(-dt * 14))
    this.torch.target.position.copy(this.torchAim)
  }

  private animate(dt: number, t: number, calm: boolean) {
    const c = this.controller
    for (const door of this.world.doors.values()) {
      door.open += (door.target - door.open) * (calm ? 1 : 1 - Math.exp(-dt * 5))
      door.pivot.rotation.y = door.open * 1.45 * (door.spec.z < 0 ? 1 : -1)
    }
    for (const rig of this.world.npcs.values()) {
      const dx = c.x - rig.anchor.x
      const dz = c.z - rig.anchor.z
      // Y-axis cylindrical facing: 2.5D portraits always face the player cleanly; .glb models turn within 4.5m.
      const facing = rig.placeholder.visible
        ? this.mode === 'explore'
        : this.mode === 'explore' && Math.hypot(dx, dz) < 4.5
      const want = facing ? Math.atan2(dx, dz) : rig.anchor.yaw
      const speed = rig.placeholder.visible ? 8 : 2.2
      rig.yaw += angleDelta(rig.yaw, want) * (calm ? 1 : 1 - Math.exp(-dt * speed))
      rig.group.rotation.y = rig.yaw
      rig.portraitMesh.position.y = calm ? 0.96 : 0.96 + Math.sin(t * 1.6 + rig.anchor.x) * 0.006
    }
    if (calm) return
    // Gentle warm pulse on uninvestigated prop clue cues so they catch the eye subtly.
    for (const [id, prop] of this.world.props) {
      if (!prop.beacon.visible) continue
      const phase = t * 2.2 + Number(id.slice(1)) * 0.7
      const glow = 0.5 + 0.5 * Math.sin(phase)
      prop.beaconMat.emissiveIntensity = 1.2 + glow * 0.9
      prop.beacon.scale.setScalar(0.85 + glow * 0.25)
    }
    // A failing starter: steady most of the time, then a short stutter every ~7s.
    const s = t % 7.3
    const on = s > 0.7 || Math.sin(s * 41) > 0.35
    this.world.flicker.light.intensity = on ? 26 : 1
    this.world.flicker.tube.emissiveIntensity = on ? 3.2 : 0.12
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.8)
    this.world.alarm.light.intensity = 1 + pulse * 6
    this.world.alarm.dome.emissiveIntensity = 0.6 + pulse * 3
    this.world.copier.intensity = 0.8 + 0.8 * (0.5 + 0.5 * Math.sin(t * 0.9))
    const pos = this.world.rain.geometry.attributes.position as THREE.BufferAttribute
    const arr = pos.array as Float32Array
    for (let i = 0; i < arr.length; i += 6) {
      arr[i + 1] -= dt * 9
      arr[i + 4] -= dt * 9
      if (arr[i + 4] < 0) {
        arr[i + 1] += 7.2
        arr[i + 4] += 7.2
      }
    }
    pos.needsUpdate = true
    this.world.glass.offset.y += dt * 0.06
  }

  /** Lightning beyond the west window: a double strike every few seconds. */
  private flash(t: number, calm: boolean): number {
    if (calm) return 0
    if (t >= this.nextFlash) {
      this.flashAt = t
      this.nextFlash = t + 6 + Math.random() * 9
    }
    const e = t - this.flashAt
    const f = e < 0.07 ? 1 : e < 0.15 ? 0.15 : e < 0.24 ? 0.75 : Math.max(0, 0.6 - (e - 0.24) * 1.4)
    this.world.lightning.light.intensity = f * 5
    this.world.lightning.sky.color.setRGB(0.04 + f * 0.5, 0.07 + f * 0.55, 0.11 + f * 0.7)
    return f * Math.max(0, 1 - Math.abs(this.controller.x + 11.2) / 14)
  }
}
