// WebGL context loss, restoration, startup failure degradation and cleanup tests
// for InstituteEngine and the InstituteWorld3D / GameView host shell.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import * as THREE from 'three'
import type { BuiltWorld, DoorRig, NpcRig, PropRig } from '../src/world3d/sceneBuilders'
import type { PostPipeline, Quality } from '../src/world3d/postProcess'
import { createPointerCapture } from '../src/world3d/pointerCapture'
import { DOORS, NPCS, PROPS } from '../src/world3d/floorplan'
import { caseSummary, continueSavedCase, json, npc, sessionView, stubFetch } from './fixtures'

interface MockRendererInstance {
  toneMapping: THREE.ToneMapping
  toneMappingExposure: number
  outputColorSpace: THREE.ColorSpace
  shadowMap: {
    enabled: boolean
    type: THREE.ShadowMapType
    needsUpdate: boolean
  }
  setPixelRatio: ReturnType<typeof vi.fn>
  getPixelRatio: ReturnType<typeof vi.fn>
  setSize: ReturnType<typeof vi.fn>
  getSize: ReturnType<typeof vi.fn>
  render: ReturnType<typeof vi.fn>
  getContext: ReturnType<typeof vi.fn>
  dispose: ReturnType<typeof vi.fn>
}

interface MockPostInstance extends PostPipeline {
  render: ReturnType<typeof vi.fn<PostPipeline['render']>>
  setSize: ReturnType<typeof vi.fn<PostPipeline['setSize']>>
  dispose: ReturnType<typeof vi.fn<PostPipeline['dispose']>>
  quality: Quality
}

const mockState = vi.hoisted(() => ({
  rendererThrow: false,
  nullContext: false,
  contextLost: false,
  gpuString: 'NVIDIA GeForce RTX 4070',
  renderers: [] as MockRendererInstance[],
  posts: [] as MockPostInstance[],
  lastSpot: null as THREE.SpotLight | null,
  lastTexture: null as THREE.Texture | null,
  lastShadowTarget: null as THREE.WebGLRenderTarget | null,
  lastShadowDepth: null as THREE.DepthTexture | null,
  worldDisposeCount: 0,
  textureDisposeCount: 0,
}))

vi.mock('three', async () => {
  const actual = await vi.importActual<typeof import('three')>('three')
  class MockWebGLRenderer {
    toneMapping = actual.NoToneMapping
    toneMappingExposure = 1
    outputColorSpace = actual.SRGBColorSpace
    shadowMap = {
      enabled: false,
      type: actual.PCFShadowMap,
      needsUpdate: false,
    }
    private pixelRatio = 1
    private width = 1280
    private height = 720
    setPixelRatio = vi.fn((r: number) => {
      this.pixelRatio = r
    })
    getPixelRatio = vi.fn(() => this.pixelRatio)
    setSize = vi.fn((w: number, h: number) => {
      this.width = w
      this.height = h
    })
    getSize = vi.fn((target: THREE.Vector2) => target.set(this.width, this.height))
    render = vi.fn()
    getContext = vi.fn(() => {
      if (mockState.nullContext) return null
      return {
        RENDERER: 0x1f01,
        isContextLost: () => mockState.contextLost,
        getExtension: (name: string) =>
          name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null,
        getParameter: () => mockState.gpuString,
      }
    })
    dispose = vi.fn()

    constructor() {
      if (mockState.rendererThrow) throw new Error('WebGL context creation failed')
      mockState.renderers.push(this as unknown as MockRendererInstance)
    }
  }
  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
  }
})

vi.mock('../src/world3d/postProcess', () => ({
  createPostPipeline: vi.fn(
    (
      _renderer: THREE.WebGLRenderer,
      _scene: THREE.Scene,
      _camera: THREE.Camera,
      quality: Quality,
    ) => {
      const pipeline: MockPostInstance = {
        quality,
        render: vi.fn<PostPipeline['render']>(),
        setSize: vi.fn<PostPipeline['setSize']>(),
        dispose: vi.fn<PostPipeline['dispose']>(),
      }
      mockState.posts.push(pipeline)
      return pipeline
    },
  ),
}))

vi.mock('../src/world3d/textures', () => ({
  disposeTextures: vi.fn(() => {
    mockState.textureDisposeCount += 1
  }),
}))

vi.mock('../src/world3d/sceneBuilders', async () => {
  const actualThree = await vi.importActual<typeof import('three')>('three')
  return {
    buildWorld: vi.fn((): BuiltWorld => {
      const root = new actualThree.Group()
      const tex = new actualThree.Texture()
      const mat = new actualThree.MeshStandardMaterial({ map: tex })
      const mesh = new actualThree.Mesh(new actualThree.BoxGeometry(1, 1, 1), mat)
      root.add(mesh)

      const spot = new actualThree.SpotLight(0xffffff, 1)
      spot.castShadow = true
      const depthTexture = new actualThree.DepthTexture(256, 256)
      const shadowTarget = new actualThree.WebGLRenderTarget(256, 256)
      shadowTarget.depthTexture = depthTexture
      spot.shadow.map = shadowTarget
      root.add(spot, spot.target)
      mockState.lastSpot = spot
      mockState.lastTexture = tex
      mockState.lastShadowTarget = shadowTarget
      mockState.lastShadowDepth = depthTexture

      const props = new Map<string, PropRig>()
      for (const p of PROPS) {
        const holder = new actualThree.Group()
        const placeholder = new actualThree.Group()
        const beaconMat = new actualThree.MeshStandardMaterial()
        const beacon = new actualThree.Mesh(new actualThree.BoxGeometry(0.1, 0.1, 0.1), beaconMat)
        beacon.visible = false
        holder.add(placeholder, beacon)
        root.add(holder)
        props.set(p.actionId, { holder, placeholder, beacon, beaconMat })
      }

      const doors = new Map<string, DoorRig>()
      for (const spec of DOORS) {
        const pivot = new actualThree.Object3D()
        const led = new actualThree.MeshStandardMaterial()
        root.add(pivot)
        doors.set(spec.sceneId, {
          spec,
          pivot,
          led,
          open: 0,
          target: 0,
          unlocked: false,
          box: {
            min: { x: spec.x - 0.5, y: 0, z: spec.z - 0.1 },
            max: { x: spec.x + 0.5, y: 2.2, z: spec.z + 0.1 },
          },
        })
      }

      const npcs = new Map<string, NpcRig>()
      for (const anchor of NPCS) {
        const group = new actualThree.Group()
        const placeholder = new actualThree.Group()
        const portraitMat = new actualThree.MeshStandardMaterial()
        const portraitMesh = new actualThree.Mesh(
          new actualThree.PlaneGeometry(0.75, 1.92),
          portraitMat,
        )
        placeholder.add(portraitMesh)
        group.add(placeholder)
        root.add(group)
        npcs.set(anchor.npcId, {
          anchor,
          group,
          placeholder,
          portraitMesh,
          portraitMat,
          yaw: anchor.yaw,
          box: {
            min: { x: anchor.x - 0.3, y: 0, z: anchor.z - 0.3 },
            max: { x: anchor.x + 0.3, y: 1.8, z: anchor.z + 0.3 },
          },
          setPortrait: vi.fn(),
        })
      }

      const rainGeo = new actualThree.BufferGeometry()
      rainGeo.setAttribute('position', new actualThree.BufferAttribute(new Float32Array(12), 3))
      const rain = new actualThree.LineSegments(rainGeo, new actualThree.LineBasicMaterial())
      const glass = new actualThree.Texture()
      root.add(rain)

      return {
        root,
        props,
        doors,
        npcs,
        occluders: [],
        flicker: { light: spot, tube: new actualThree.MeshStandardMaterial() },
        alarm: {
          light: new actualThree.PointLight(),
          dome: new actualThree.MeshStandardMaterial(),
        },
        copier: new actualThree.PointLight(),
        lightning: {
          light: new actualThree.DirectionalLight(),
          sky: new actualThree.MeshBasicMaterial(),
        },
        rain,
        glass,
      }
    }),
    disposeWorld: vi.fn(() => {
      mockState.worldDisposeCount += 1
    }),
  }
})

import { InstituteEngine, type EngineCallbacks } from '../src/world3d/InstituteEngine'
import GameView from '../src/views/GameView.vue'
import { useStageStore } from '../src/stores/stage'

function createRafHarness() {
  let nextId = 1
  const queue = new Map<number, FrameRequestCallback>()
  const raf = vi.fn((cb: FrameRequestCallback) => {
    const id = nextId++
    queue.set(id, cb)
    return id
  })
  const caf = vi.fn((id: number) => {
    queue.delete(id)
  })
  vi.stubGlobal('requestAnimationFrame', raf)
  vi.stubGlobal('cancelAnimationFrame', caf)
  return {
    raf,
    caf,
    pending: () => queue.size,
    step: (now = performance.now()) => {
      const entries = [...queue.entries()]
      queue.clear()
      for (const [, cb] of entries) cb(now)
    },
  }
}

function makeCallbacks() {
  return {
    onTarget: vi.fn(),
    onRegion: vi.fn(),
    onInteract: vi.fn(),
    onPose: vi.fn(),
    onLockChange: vi.fn(),
    onLockedDoor: vi.fn(),
    onLowFps: vi.fn(),
    onContextLost: vi.fn(),
    onContextRestored: vi.fn(),
  } satisfies EngineCallbacks
}

function createCanvas() {
  const canvas = document.createElement('canvas')
  Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 720 })
  canvas.requestPointerLock = vi.fn()
  document.body.appendChild(canvas)
  return canvas
}

beforeEach(() => {
  mockState.rendererThrow = false
  mockState.nullContext = false
  mockState.contextLost = false
  mockState.gpuString = 'NVIDIA GeForce RTX 4070'
  mockState.renderers = []
  mockState.posts = []
  mockState.lastSpot = null
  mockState.lastTexture = null
  mockState.lastShadowTarget = null
  mockState.lastShadowDepth = null
  mockState.worldDisposeCount = 0
  mockState.textureDisposeCount = 0
  localStorage.clear()
  setActivePinia(createPinia())
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('InstituteEngine WebGL context loss & restoration', () => {
  it('handles webglcontextlost and webglcontextrestored cleanly', () => {
    const raf = createRafHarness()
    const canvas = createCanvas()
    const callbacks = makeCallbacks()
    let pointerLockEl: Element | null = null
    const exitPointerLock = vi.fn(() => {
      pointerLockEl = null
    })
    Object.defineProperty(document, 'pointerLockElement', {
      configurable: true,
      get: () => pointerLockEl,
    })
    Object.defineProperty(document, 'exitPointerLock', {
      configurable: true,
      value: exitPointerLock,
    })

    const engine = new InstituteEngine(canvas, callbacks, {
      quality: 'cinematic',
      sensitivity: 1,
      flashlight: true,
      reducedMotion: false,
      capture: createPointerCapture(),
      roomLabels: { S01: '档案室', S02: '资料室', S03: '数据中心', S04: '配电室' },
    })
    engine.setMode('explore')

    // Simulate active pointer lock and one normal frame.
    pointerLockEl = canvas
    document.dispatchEvent(new Event('pointerlockchange'))
    expect(callbacks.onLockChange).toHaveBeenLastCalledWith(true)

    const initialPost = mockState.posts[0]
    const renderer = mockState.renderers[0]
    expect(initialPost.render).toHaveBeenCalledTimes(1)
    expect(raf.pending()).toBe(1)

    // Trigger webglcontextlost
    mockState.contextLost = true
    const lostEvent = new Event('webglcontextlost', { cancelable: true })
    canvas.dispatchEvent(lostEvent)

    expect(lostEvent.defaultPrevented).toBe(true)
    expect(engine.isContextLost).toBe(true)
    expect(callbacks.onContextLost).toHaveBeenCalledTimes(1)
    expect(raf.caf).toHaveBeenCalled()
    expect(raf.pending()).toBe(0)
    expect(exitPointerLock).toHaveBeenCalledTimes(1)
    expect(callbacks.onLockChange).toHaveBeenLastCalledWith(false)

    // Guarded while lost: resize, requestLock, quality changes and rendering stay quiet.
    renderer.setSize.mockClear()
    initialPost.setSize.mockClear()
    initialPost.render.mockClear()
    window.dispatchEvent(new Event('resize'))
    expect(renderer.setSize).not.toHaveBeenCalled()
    expect(initialPost.setSize).not.toHaveBeenCalled()

    engine.requestLock()
    expect(canvas.requestPointerLock).not.toHaveBeenCalled()

    // KeyE / click input while context is lost must not fire onInteract.
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }))
    canvas.dispatchEvent(new MouseEvent('click'))
    expect(callbacks.onInteract).not.toHaveBeenCalled()

    // Changing quality while lost is deferred until restore.
    engine.setQuality('performance')
    expect(initialPost.dispose).not.toHaveBeenCalled()
    expect(mockState.posts).toHaveLength(1)

    const shadowTargetDispose = vi.spyOn(mockState.lastShadowTarget!, 'dispose')
    const shadowDepthDispose = vi.spyOn(mockState.lastShadowDepth!, 'dispose')
    const texVersionBefore = mockState.lastTexture!.version

    // Trigger webglcontextrestored
    mockState.contextLost = false
    canvas.dispatchEvent(new Event('webglcontextrestored'))

    expect(engine.isContextLost).toBe(false)
    expect(callbacks.onContextRestored).toHaveBeenCalledTimes(1)
    // Old post-processing pipeline disposed and rebuilt with the pending quality setting.
    expect(initialPost.dispose).toHaveBeenCalledTimes(1)
    expect(mockState.posts).toHaveLength(2)
    const restoredPost = mockState.posts[1]
    expect(restoredPost.quality).toBe('performance')
    // Shadow render targets & procedural textures invalidated for clean GPU re-upload.
    expect(shadowTargetDispose).toHaveBeenCalledTimes(1)
    expect(shadowDepthDispose).toHaveBeenCalledTimes(1)
    expect(mockState.lastSpot!.shadow.map).toBeNull()
    expect(mockState.lastSpot!.shadow.needsUpdate).toBe(true)
    expect(mockState.lastTexture!.version).toBeGreaterThan(texVersionBefore)
    // Renderer resized & shadowMap marked for update, loop resumed.
    expect(renderer.setSize).toHaveBeenCalledWith(1280, 720, false)
    expect(restoredPost.setSize).toHaveBeenCalledWith(1280, 720)
    expect(renderer.shadowMap.needsUpdate).toBe(true)
    expect(restoredPost.render).toHaveBeenCalledTimes(1)
    expect(raf.pending()).toBe(1)

    // Next frame renders normally.
    raf.step(performance.now() + 16)
    expect(restoredPost.render).toHaveBeenCalledTimes(2)

    engine.dispose()
  })

  it('removes webglcontextlost and webglcontextrestored listeners on dispose()', () => {
    createRafHarness()
    const canvas = createCanvas()
    const removeSpy = vi.spyOn(canvas, 'removeEventListener')
    const callbacks = makeCallbacks()

    const engine = new InstituteEngine(canvas, callbacks, {
      quality: 'cinematic',
      sensitivity: 1,
      flashlight: true,
      reducedMotion: false,
      capture: createPointerCapture(),
      roomLabels: { S01: '档案室', S02: '资料室', S03: '数据中心', S04: '配电室' },
    })

    engine.dispose()
    const removedEvents = removeSpy.mock.calls.map(([type]) => type)
    expect(removedEvents).toContain('webglcontextlost')
    expect(removedEvents).toContain('webglcontextrestored')

    // Events fired after dispose must not be intercepted or invoke callbacks.
    const lostAfterDispose = new Event('webglcontextlost', { cancelable: true })
    canvas.dispatchEvent(lostAfterDispose)
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(lostAfterDispose.defaultPrevented).toBe(false)
    expect(callbacks.onContextLost).not.toHaveBeenCalled()
    expect(callbacks.onContextRestored).not.toHaveBeenCalled()
  })

  it('fails cleanly when WebGL context is unavailable at startup', () => {
    createRafHarness()
    const canvas = createCanvas()
    const callbacks = makeCallbacks()

    mockState.nullContext = true
    expect(
      () =>
        new InstituteEngine(canvas, callbacks, {
          quality: 'cinematic',
          sensitivity: 1,
          flashlight: true,
          reducedMotion: false,
          capture: createPointerCapture(),
          roomLabels: { S01: '档案室', S02: '资料室', S03: '数据中心', S04: '配电室' },
        }),
    ).toThrow('WebGL context unavailable')
    expect(mockState.renderers[0].dispose).toHaveBeenCalledTimes(1)

    mockState.nullContext = false
    mockState.rendererThrow = true
    expect(
      () =>
        new InstituteEngine(canvas, callbacks, {
          quality: 'cinematic',
          sensitivity: 1,
          flashlight: true,
          reducedMotion: false,
          capture: createPointerCapture(),
          roomLabels: { S01: '档案室', S02: '资料室', S03: '数据中心', S04: '配电室' },
        }),
    ).toThrow('WebGL context creation failed')
  })
})

describe('InstituteWorld3D / GameView 2D fallback UI', () => {
  function stubBrowserWebgl(available: boolean) {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    )
    const loseContext = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => {
      if (!available) return null
      if (kind === 'webgl2' || kind === 'webgl') {
        return {
          getExtension: (ext: string) => (ext === 'WEBGL_lose_context' ? { loseContext } : null),
        } as unknown as RenderingContext
      }
      return null
    }) as typeof HTMLCanvasElement.prototype.getContext)
    return { loseContext }
  }

  async function mountGame() {
    const view = sessionView()
    view.scenes.push({
      scene_id: 'S02',
      name: '资料室',
      description: '借阅柜台。',
      visited: false,
      actions: [
        {
          action_id: 'A05',
          label: '翻阅借阅簿',
          completed: false,
          enabled: true,
          disabled_reason: null,
        },
      ],
    })
    view.npcs = [npc()]
    stubFetch({
      'POST /api/v1/visitors': () => json(201, { current_session_id: view.session.session_id }),
      'GET /api/v1/cases': () => json(200, { items: [caseSummary] }),
      'GET /api/v1/sessions/current': () =>
        json(200, { current_session_id: view.session.session_id, session: view }),
    })
    const wrapper = mount(GameView, { attachTo: document.body })
    await flushPromises()
    await continueSavedCase(wrapper)
    return wrapper
  }

  it('surfaces the 2D fallback prompt on context loss, supports 2D actions, and dismisses on restore', async () => {
    createRafHarness()
    stubBrowserWebgl(true)
    const wrapper = await mountGame()
    const stage = useStageStore()

    // Initial state: 3D running, no fallback prompt or backdrop.
    expect(stage.world3d).toBe(true)
    expect(wrapper.find('canvas.world3d').exists()).toBe(true)
    expect(wrapper.find('[data-testid="webgl-fallback-overlay"]').exists()).toBe(false)
    expect(wrapper.find('.backdrop').exists()).toBe(false)

    // Simulate WebGL context loss.
    mockState.contextLost = true
    const canvasEl = wrapper.get('canvas.world3d').element as HTMLCanvasElement
    const lost = new Event('webglcontextlost', { cancelable: true })
    canvasEl.dispatchEvent(lost)
    await flushPromises()

    expect(lost.defaultPrevented).toBe(true)
    expect(stage.world3d).toBe(false)
    expect(stage.webglFallback).toBe('lost')
    // Canvas stays mounted (hidden via class) so webglcontextrestored can arrive; painted backdrop stands in.
    expect(wrapper.get('canvas.world3d').classes()).toContain('is-lost')
    expect(wrapper.find('.backdrop').exists()).toBe(true)
    expect(wrapper.get('#floorplan').classes()).toContain('inline')

    const overlay = wrapper.get('[data-testid="webgl-fallback-overlay"]')
    expect(overlay.text()).toContain('3D 画面暂时中断')
    expect(overlay.find('[data-testid="webgl-use-2d"]').exists()).toBe(true)
    expect(overlay.find('[data-testid="webgl-open-dossier"]').exists()).toBe(false)
    expect(overlay.find('[data-testid="webgl-retry-3d"]').exists()).toBe(true)

    // Clicking a 2D room jump opens its investigation window and collapses to the compact bar.
    await overlay.get('[data-testid="webgl-room-S02"]').trigger('click')
    await flushPromises()
    expect(stage.sceneId).toBe('S02')
    expect(wrapper.find('[data-testid="room-backdrop"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="scene-S02"]').isVisible()).toBe(true)
    expect(wrapper.find('[data-testid="webgl-fallback-overlay"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="webgl-fallback-bar"]').exists()).toBe(true)

    // Triggering webglcontextrestored dismisses the 2D prompt and resumes 3D automatically.
    mockState.contextLost = false
    canvasEl.dispatchEvent(new Event('webglcontextrestored'))
    await flushPromises()

    expect(stage.world3d).toBe(true)
    expect(stage.webglFallback).toBeNull()
    expect(wrapper.find('[data-testid="webgl-fallback-overlay"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="webgl-fallback-bar"]').exists()).toBe(false)
    expect(wrapper.get('canvas.world3d').classes()).not.toContain('is-lost')
    expect(wrapper.find('.backdrop').exists()).toBe(false)
    wrapper.unmount()
  })

  it('degrades to the 2D fallback UI on startup WebGL failure and allows retrying 3D', async () => {
    createRafHarness()
    stubBrowserWebgl(true)
    mockState.rendererThrow = true
    const wrapper = await mountGame()
    const stage = useStageStore()

    expect(stage.world3d).toBe(false)
    expect(stage.webglFallback).toBe('failed')
    expect(wrapper.find('.backdrop').exists()).toBe(true)
    const overlay = wrapper.get('[data-testid="webgl-fallback-overlay"]')
    expect(overlay.text()).toContain('2D 平面勘查视图')

    // Retry while WebGL still fails: stays calm and reports inline message.
    await overlay.get('[data-testid="webgl-retry-3d"]').trigger('click')
    await flushPromises()
    expect(stage.world3d).toBe(false)
    expect(wrapper.get('[data-testid="webgl-retry-note"]').text()).toContain('重新初始化失败')

    // The 2D board owns its sections; the prompt offers no duplicate drawer shortcuts.
    expect(overlay.find('[data-testid="webgl-open-dossier"]').exists()).toBe(false)
    expect(overlay.find('[data-testid="webgl-open-suspects"]').exists()).toBe(false)
    await overlay.get('[data-testid="webgl-use-2d"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="webgl-fallback-bar"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="board-evidence"]').exists()).toBe(true)

    // Retry once WebGL is available again: 3D recovers cleanly.
    mockState.rendererThrow = false
    await wrapper
      .get('[data-testid="webgl-fallback-bar"] [data-testid="webgl-retry-3d"]')
      .trigger('click')
    await flushPromises()
    expect(stage.world3d).toBe(true)
    expect(stage.webglFallback).toBeNull()
    expect(wrapper.find('[data-testid="webgl-fallback-bar"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows the 2D fallback prompt when browser WebGL probe returns null', async () => {
    createRafHarness()
    stubBrowserWebgl(false)
    const wrapper = await mountGame()
    const stage = useStageStore()

    expect(stage.world3d).toBe(false)
    expect(stage.webglFallback).toBe('failed')
    expect(wrapper.find('canvas.world3d').exists()).toBe(false)
    expect(wrapper.find('.backdrop').exists()).toBe(true)
    expect(wrapper.get('[data-testid="webgl-fallback-overlay"]').text()).toContain(
      '2D 平面勘查视图',
    )
    await wrapper.get('[data-testid="webgl-use-2d"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="webgl-fallback-overlay"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="webgl-fallback-bar"]').exists()).toBe(true)
    expect(wrapper.get('#floorplan').isVisible()).toBe(true)
    wrapper.unmount()
  })

  it('unmounts 3D on switching case_001 -> case_002 and remounts cleanly on switching back to case_001', async () => {
    createRafHarness()
    stubBrowserWebgl(true)

    const case2Summary = {
      case_id: 'case_002',
      case_version: '1',
      title: '夜行卧铺',
      synopsis: '列车包厢命案。',
    }
    const view1 = sessionView({
      session_id: '00000000-0000-4000-8000-000000000101',
      case_id: 'case_001',
      state_version: 2,
    })
    const view2 = sessionView({
      session_id: '00000000-0000-4000-8000-000000000202',
      case_id: 'case_002',
      case_version: '1',
      title: '夜行卧铺',
      state_version: 2,
    })
    view2.scenes = [
      {
        scene_id: 'CAR_01',
        name: '一号软卧车厢',
        description: '包厢走廊。',
        visited: false,
        actions: [
          {
            action_id: 'A01',
            label: '检查卧铺行李架',
            completed: false,
            enabled: true,
            disabled_reason: null,
          },
        ],
      },
    ]
    const view1Back = sessionView({
      session_id: '00000000-0000-4000-8000-000000000303',
      case_id: 'case_001',
      state_version: 2,
    })

    let current = view1
    let carInvestigations = 0
    stubFetch({
      'POST /api/v1/visitors': () => json(201, { current_session_id: current.session.session_id }),
      'GET /api/v1/cases': () => json(200, { items: [caseSummary, case2Summary] }),
      'GET /api/v1/sessions/current': () =>
        json(200, { current_session_id: current.session.session_id, session: current }),
      'POST /api/v1/sessions': (init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { case_id: string }
        current = body.case_id === 'case_002' ? view2 : view1Back
        return json(201, { result_state_version: 2, data: current })
      },
      [`POST /api/v1/sessions/${view2.session.session_id}/scenes/CAR_01/investigations`]: () => {
        carInvestigations += 1
        return json(201, { result_state_version: 3, data: {} })
      },
    })

    const wrapper = mount(GameView, { attachTo: document.body })
    await flushPromises()
    await continueSavedCase(wrapper)
    const stage = useStageStore()

    // 1. case_001 mounts 3D engine and sets world3d = true; floorplan uses 3D eyebrow/label.
    expect(stage.world3d).toBe(true)
    expect(wrapper.find('canvas.world3d').exists()).toBe(true)
    expect(mockState.posts).toHaveLength(1)
    expect(wrapper.get('#floorplan').attributes('aria-label')).toBe('研究所平面图 · 勘查记录')
    expect(wrapper.get('#floorplan .eyebrow').text()).toBe('研究所平面图 · 勘查记录')

    // 2. Switch case_001 -> case_002 via settings modal: 3D engine disposes and unmounts cleanly.
    await wrapper.get('[data-testid="open-settings"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="switch-case-case_002"]').trigger('click')
    await wrapper.get('[data-testid="confirm-switch-case_002"]').trigger('click')
    await flushPromises()

    expect(stage.world3d).toBe(false)
    expect(stage.webglFallback).toBeNull()
    expect(wrapper.find('canvas.world3d').exists()).toBe(false)
    expect(mockState.posts[0].dispose).toHaveBeenCalledTimes(1)
    expect(mockState.worldDisposeCount).toBe(1)
    expect(wrapper.find('.backdrop').exists()).toBe(true)
    expect(wrapper.find('.backdrop img.art').exists()).toBe(false)
    expect(wrapper.get('#floorplan').classes()).toContain('inline')
    expect(wrapper.get('#floorplan').attributes('aria-label')).toBe('勘查记录')

    // 2D investigation runs inside the room window in case_002.
    await wrapper.get('[data-testid="location-CAR_01"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="action-A01"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="inspect-complete"]').trigger('click')
    await flushPromises()
    expect(carInvestigations).toBe(1)

    // 3. Switch case_002 -> case_001: fresh 3D engine mounts and renders with no leftover state.
    await wrapper.get('[data-testid="open-settings"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="switch-case-case_001"]').trigger('click')
    await wrapper.get('[data-testid="confirm-switch-case_001"]').trigger('click')
    await flushPromises()

    expect(stage.world3d).toBe(true)
    expect(wrapper.find('canvas.world3d').exists()).toBe(true)
    expect(mockState.posts).toHaveLength(2)
    expect(wrapper.find('.backdrop').exists()).toBe(false)
    expect(wrapper.get('#floorplan').attributes('aria-label')).toBe('研究所平面图 · 勘查记录')
    wrapper.unmount()
  })
})
