import * as THREE from 'three'
import type { BackdropAtmosphere } from '../assets/stageManifest'

// A WebGL layer of depth-sorted rain, bokeh dust, volumetric light cones and floor
// ripples over the DOM backdrop art. All motion runs in the shaders from uTime.

const FOV = 50
const CAM_Z = 5
const TAN = Math.tan((FOV * Math.PI) / 360)
const ANGLE = (14 * Math.PI) / 180
const FALL = new THREE.Vector2(-Math.sin(ANGLE), -Math.cos(ANGLE))

type Rgb = [number, number, number]
const RAIN_RGB: Rgb = [205, 222, 242]
const MOTE_RGB: Record<BackdropAtmosphere, Rgb> = {
  rain: [236, 232, 223],
  'warm-lamp': [236, 200, 140],
  copier: [120, 210, 156],
  datacenter: [100, 164, 240],
  alarm: [224, 112, 95],
  spotlight: [236, 226, 205],
}

// Fog per room: tint, peak opacity, how high it climbs (0 floor .. 1 ceiling, from the
// bottom) and an optional light it glows around (screen x, y, strength).
interface FogSpec {
  rgb: Rgb
  density: number
  top: number
  light?: [number, number, number]
}
const FOG: Record<BackdropAtmosphere, FogSpec> = {
  rain: { rgb: [150, 172, 200], density: 0.5, top: 0.62 }, // ground mist over the forecourt
  'warm-lamp': { rgb: [168, 148, 122], density: 0.3, top: 1, light: [0.65, 0.6, 1.4] },
  copier: { rgb: [120, 158, 140], density: 0.28, top: 0.85 },
  datacenter: { rgb: [96, 136, 196], density: 0.38, top: 0.55 }, // cold air pooling low
  alarm: { rgb: [150, 98, 88], density: 0.32, top: 0.9, light: [0.76, 0.62, 1.2] },
  spotlight: { rgb: [176, 172, 162], density: 0.34, top: 1, light: [0.64, 0.6, 1.6] },
}

const color = ([r, g, b]: Rgb) => new THREE.Color(r / 255, g / 255, b / 255)
const rand = (min: number, max: number) => min + Math.random() * (max - min)

export interface AtmosphereScene {
  resize(width: number, height: number, dpr: number): void
  setAtmosphere(atmosphere: BackdropAtmosphere | undefined): void
  setPointer(nx: number, ny: number): void
  render(timeSec: number): void
  clear(): void
  dispose(): void
}

export function createAtmosphereScene(canvas: HTMLCanvasElement): AtmosphereScene {
  // Use the CSS layers when this decorative effect would require software rendering.
  const context = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    failIfMajorPerformanceCaveat: true,
  })
  if (!context) throw new Error('Hardware WebGL unavailable for backdrop effects')
  const renderer = new THREE.WebGLRenderer({ canvas, context })
  renderer.setClearColor(0x000000, 0)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50)
  camera.position.z = CAM_Z

  const shared = {
    uTime: { value: 0 },
    uFade: { value: 0 },
    uPixelRatio: { value: 1 },
  }
  let width = 1
  let height = 1
  let atmosphere: BackdropAtmosphere | undefined
  let group: THREE.Group | null = null
  let update: ((t: number, dt: number) => void) | null = null
  let fadeStart = -1
  let lastTime = 0
  const pointer = new THREE.Vector2()

  // World units per screen pixel on the plane at world depth z.
  const pxAt = (z: number) => (2 * TAN * (CAM_Z - z)) / height
  // Screen fraction (0..1, top-left origin) to world position on the plane at depth z.
  function at(fx: number, fy: number, z: number) {
    const hh = TAN * (CAM_Z - z)
    const hw = hh * (width / height)
    return new THREE.Vector3((fx * 2 - 1) * hw, (1 - fy * 2) * hh, z)
  }

  function material(vertexShader: string, fragmentShader: string, uniforms: object) {
    return new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { ...shared, ...uniforms },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    })
  }

  function instanced(base: THREE.BufferGeometry, count: number, attrs: Record<string, number>) {
    const geo = new THREE.InstancedBufferGeometry()
    geo.index = base.index
    geo.setAttribute('position', base.getAttribute('position'))
    geo.setAttribute('uv', base.getAttribute('uv'))
    geo.instanceCount = count
    const arrays: Record<string, Float32Array> = {}
    for (const [name, size] of Object.entries(attrs)) {
      arrays[name] = new Float32Array(count * size)
      geo.setAttribute(name, new THREE.InstancedBufferAttribute(arrays[name], size))
    }
    return { geo, arrays }
  }

  // Rain streaks as soft instanced quads, head bright and tail fading.
  function rain(count: number, fx: [number, number], fyEnd: number, layerBias: number) {
    const { geo, arrays } = instanced(new THREE.PlaneGeometry(1, 1), count, {
      aStart: 3,
      aParams: 4,
      aMisc: 2,
    })
    for (let i = 0; i < count; i++) {
      const r = Math.random()
      const layer = r < 0.2 + layerBias ? 2 : r < 0.55 ? 1 : 0
      const z = [-7, -2.5, 1.8][layer] + rand(-0.6, 0.6)
      const px = pxAt(z)
      const start = at(rand(fx[0], fx[1]), -0.04, z)
      const end = at(0, fyEnd, z)
      const span = (start.y - end.y) / Math.cos(ANGLE)
      arrays.aStart.set([start.x, start.y, z], i * 3)
      arrays.aParams.set(
        [
          span,
          (520 + layer * 300 + rand(0, 200)) * px,
          (20 + layer * 14 + rand(0, 14)) * px,
          (2.4 + layer * 1.8) * px * (layer === 2 ? 1.6 : 1),
        ],
        i * 4,
      )
      arrays.aMisc.set([0.34 + layer * 0.16 + rand(0, 0.1), rand(0, span)], i * 2)
    }
    const mat = material(
      /* glsl */ `
      uniform float uTime;
      uniform vec2 uDir;
      attribute vec3 aStart;
      attribute vec4 aParams;
      attribute vec2 aMisc;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        float travel = mod(aMisc.y + uTime * aParams.y, aParams.x);
        float k = travel / aParams.x;
        vec2 side = vec2(-uDir.y, uDir.x);
        vec2 head = aStart.xy + uDir * travel;
        vec2 p = head - uDir * (0.5 - position.y) * aParams.z + side * position.x * aParams.w;
        vUv = uv;
        vAlpha = aMisc.x * smoothstep(0.0, 0.05, k) * (1.0 - smoothstep(0.92, 1.0, k));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, aStart.z, 1.0);
      }`,
      /* glsl */ `
      uniform vec3 uColor;
      uniform float uFade;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
        float a = vAlpha * across * across * pow(vUv.y, 1.3) * uFade;
        gl_FragColor = vec4(uColor, a);
      }`,
      { uColor: { value: color(RAIN_RGB) }, uDir: { value: FALL } },
    )
    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = false
    return mesh
  }

  // Dust as point sprites; motes off the focal plane swell into soft bokeh discs.
  function motes(count: number, box: [number, number, number, number], rgb: Rgb) {
    const geo = new THREE.BufferGeometry()
    const pos = new Float32Array(count * 3)
    const misc = new Float32Array(count * 4) // size px, phase, sway, alpha
    const range = new Float32Array(count * 2) // rise span, rise speed
    for (let i = 0; i < count; i++) {
      const z = rand(-3, 3.2)
      const bottom = at(rand(box[0], box[1]), box[3], z)
      const top = at(0, box[2], z)
      const span = top.y - bottom.y
      pos.set([bottom.x, bottom.y, z], i * 3)
      misc.set([rand(2, 4.5), Math.random(), rand(4, 12) * pxAt(z), rand(0.25, 0.6)], i * 4)
      range.set([span, rand(4, 11) * pxAt(z)], i * 2)
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('aMisc', new THREE.BufferAttribute(misc, 4))
    geo.setAttribute('aRange', new THREE.BufferAttribute(range, 2))
    const mat = material(
      /* glsl */ `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute vec4 aMisc;
      attribute vec2 aRange;
      varying float vAlpha;
      varying float vBlur;
      void main() {
        float phase = aMisc.y * 6.2832;
        float rise = mod(uTime * aRange.y + aMisc.y * aRange.x, aRange.x);
        float k = rise / aRange.x;
        vec3 p = position + vec3(sin(uTime * 0.35 + phase) * aMisc.z, rise, 0.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        vBlur = clamp(abs(dist - 5.0) / 3.0, 0.0, 1.0);
        gl_PointSize = aMisc.x * uPixelRatio * (1.0 + vBlur * 4.0) * (5.0 / dist);
        float twinkle = 0.55 + 0.45 * sin(uTime * 1.7 + phase);
        vAlpha = aMisc.w * twinkle * smoothstep(0.0, 0.15, k) * (1.0 - smoothstep(0.75, 1.0, k))
          / (1.0 + vBlur * 3.0);
        gl_Position = projectionMatrix * mv;
      }`,
      /* glsl */ `
      uniform vec3 uColor;
      uniform float uFade;
      varying float vAlpha;
      varying float vBlur;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float disc = 1.0 - smoothstep(mix(0.15, 0.7, vBlur), 1.0, d);
        float rim = vBlur * smoothstep(0.55, 0.85, d) * (1.0 - smoothstep(0.85, 1.0, d)) * 0.7;
        float a = (disc + rim) * vAlpha * uFade;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
      { uColor: { value: color(rgb) } },
    )
    const points = new THREE.Points(geo, mat)
    points.frustumCulled = false
    return points
  }

  // A hollow cone lit from inside: bright at the source, soft at the silhouette, faint rays.
  function lightCone(
    apex: [number, number],
    base: [number, number],
    radiusFrac: number,
    z: number,
    rgb: Rgb,
    intensity: number,
  ) {
    const a = at(apex[0], apex[1], z)
    const b = at(base[0], base[1], z)
    const axis = a.clone().sub(b)
    const h = axis.length()
    const radius = radiusFrac * 2 * TAN * (CAM_Z - z) * (width / height)
    const geo = new THREE.ConeGeometry(radius, h, 64, 1, true)
    geo.translate(0, -h / 2, 0) // apex at the pivot so the cone sways from its lamp
    const mat = material(
      /* glsl */ `
      uniform float uHeight;
      varying float vH;
      varying float vFacing;
      varying float vAngle;
      void main() {
        vH = 1.0 + position.y / uHeight;
        vAngle = atan(position.z, position.x);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vFacing = abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
      /* glsl */ `
      uniform vec3 uColor;
      uniform float uFade;
      uniform float uTime;
      uniform float uIntensity;
      varying float vH;
      varying float vFacing;
      varying float vAngle;
      void main() {
        float rays = 0.7 + 0.3 * sin(vAngle * 9.0 + uTime * 0.15) * sin(vAngle * 4.0 - uTime * 0.1);
        float along = pow(vH, 1.6) * smoothstep(1.0, 0.94, vH);
        float flicker = 0.92 + 0.08 * sin(uTime * 2.3) * sin(uTime * 0.7);
        float a = uIntensity * pow(vFacing, 2.5) * along * rays * flicker * uFade;
        gl_FragColor = vec4(uColor, a);
      }`,
      { uColor: { value: color(rgb) }, uHeight: { value: h }, uIntensity: { value: intensity } },
    )
    mat.side = THREE.DoubleSide
    const cone = new THREE.Mesh(geo, mat)
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize())
    const pivot = new THREE.Group()
    pivot.position.copy(a)
    pivot.add(cone)
    return pivot
  }

  // Rings spreading on the wet ground plane; perspective flattens them for free.
  function ripples(count: number) {
    const { geo, arrays } = instanced(new THREE.PlaneGeometry(1, 1), count, {
      aCenter: 3,
      aRipple: 3, // radius, life, offset
    })
    const groundY = -1.2
    for (let i = 0; i < count; i++) {
      const dist = rand(2.7, 4)
      const z = CAM_Z - dist
      const hw = TAN * dist * (width / height)
      arrays.aCenter.set([rand(-0.84, 0.84) * hw, groundY, z], i * 3)
      const life = rand(0.8, 1.45)
      arrays.aRipple.set([rand(22, 40) * pxAt(z), life, rand(0, life)], i * 3)
    }
    const mat = material(
      /* glsl */ `
      uniform float uTime;
      attribute vec3 aCenter;
      attribute vec3 aRipple;
      varying vec2 vUv;
      varying float vT;
      void main() {
        vT = mod(uTime + aRipple.z, aRipple.y) / aRipple.y;
        vec3 p = aCenter + vec3(position.x, 0.0, -position.y) * aRipple.x * 2.0;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
      /* glsl */ `
      uniform vec3 uColor;
      uniform float uFade;
      varying vec2 vUv;
      varying float vT;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float r = 0.2 + vT * 0.8;
        float ring = 1.0 - smoothstep(0.0, 0.05, abs(d - r));
        float inner = (1.0 - smoothstep(0.0, 0.05, abs(d - r * 0.55))) * 0.5;
        gl_FragColor = vec4(uColor, (ring + inner) * (1.0 - vT) * 0.32 * uFade);
      }`,
      { uColor: { value: color([195, 214, 236]) } },
    )
    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = false
    return mesh
  }

  // One drifting fog sheet: domain-warped fbm on a plane that overfills the view so the
  // camera parallax never shows its edge. Lit up around the scene's light source.
  function fogSheet(spec: FogSpec, z: number, scale: number, speed: number, density: number) {
    const margin = 1.25
    const hh = TAN * (CAM_Z - z) * margin
    const aspect = width / height
    const light = spec.light ?? [0.5, 0.5, 0]
    const mat = material(
      /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
      /* glsl */ `
      uniform float uTime;
      uniform float uFade;
      uniform float uDensity;
      uniform float uTop;
      uniform float uSpeed;
      uniform float uScale;
      uniform float uAspect;
      uniform vec2 uSeed;
      uniform vec3 uColor;
      uniform vec3 uLight;
      varying vec2 vUv;
      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = r * p * 2.02;
          a *= 0.5;
        }
        return v;
      }
      void main() {
        vec2 p = vec2(vUv.x * uAspect, vUv.y) * uScale + uSeed;
        float t = uTime;
        // The warp field evolves on its own clock, so the fog curls instead of sliding.
        vec2 q = vec2(fbm(p + vec2(0.0, t * 0.03)), fbm(p + vec2(5.2, 1.3) - vec2(t * 0.025, 0.0)));
        float f = fbm(p + 1.8 * q + vec2(t * uSpeed, 0.0));
        float cloud = smoothstep(0.38, 0.85, f);
        float mask = 1.0 - smoothstep(uTop * 0.3, uTop, vUv.y);
        float edge = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x)
          * smoothstep(0.0, 0.08, vUv.y);
        vec2 dl = (vUv - uLight.xy) * vec2(uAspect, 1.0);
        float lit = 1.0 + uLight.z * exp(-dot(dl, dl) * 7.0);
        gl_FragColor = vec4(uColor * lit, cloud * mask * edge * uDensity * uFade);
      }`,
      {
        uColor: { value: color(spec.rgb) },
        uDensity: { value: density },
        uTop: { value: spec.top },
        uSpeed: { value: speed },
        uScale: { value: scale },
        uAspect: { value: aspect },
        uSeed: { value: new THREE.Vector2(rand(0, 40), rand(0, 40)) },
        // Screen fraction to this sheet's uv (it is `margin` times the view, y up).
        uLight: {
          value: new THREE.Vector3(
            (light[0] - 0.5) / margin + 0.5,
            (0.5 - light[1]) / margin + 0.5,
            light[2],
          ),
        },
      },
    )
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * hh * aspect, 2 * hh), mat)
    mesh.position.z = z
    return mesh
  }

  // Far, mid and near sheets drifting at different speeds give the fog depth.
  function fog(spec: FogSpec) {
    const g = new THREE.Group()
    g.add(
      fogSheet(spec, -6, 1.6, 0.012, spec.density * 0.9),
      fogSheet(spec, -1.5, 2.4, 0.022, spec.density * 0.7),
      fogSheet(spec, 2.6, 1.1, 0.04, spec.density * 0.45),
    )
    return g
  }

  // Lightning: a screen-space glow high over the city, decaying fast.
  function flash() {
    const intensity = { value: 0 }
    const mat = material(
      /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      /* glsl */ `
      uniform float uIntensity;
      uniform float uAspect;
      varying vec2 vUv;
      void main() {
        vec2 d = (vUv - vec2(0.35, 0.84)) * vec2(uAspect, 1.0);
        float glow = 1.0 - smoothstep(0.0, 0.9, length(d));
        gl_FragColor = vec4(0.69, 0.8, 0.93, glow * smoothstep(0.3, 0.6, vUv.y) * uIntensity);
      }`,
      { uIntensity: intensity, uAspect: { value: width / height } },
    )
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)
    mesh.frustumCulled = false
    let timer = rand(4, 8)
    return {
      mesh,
      tick(dt: number) {
        timer -= dt
        if (timer <= 0) {
          // A double strike: the second pulse lands a beat after the first.
          intensity.value = 0.16
          timer = Math.random() < 0.35 ? 0.18 : rand(8, 14)
        }
        intensity.value *= Math.pow(0.04, dt)
      },
    }
  }

  function build(next: BackdropAtmosphere | undefined) {
    const g = new THREE.Group()
    let tick: ((t: number, dt: number) => void) | null = null
    const motesRgb = next ? MOTE_RGB[next] : MOTE_RGB.rain
    if (next === 'rain') {
      const f = flash()
      g.add(
        f.mesh,
        rain(320, [-0.05, 1.3], 1.02, 0),
        ripples(14),
        motes(24, [0.1, 0.9, 0.2, 0.9], motesRgb),
      )
      tick = (_t, dt) => f.tick(dt)
    } else if (next === 'warm-lamp') {
      const cone = lightCone([0.655, 0.535], [0.62, 0.7], 0.07, 0, [236, 196, 128], 1.0)
      g.add(
        cone,
        rain(60, [0.91, 1.04], 0.72, 0),
        motes(40, [0.55, 0.75, 0.45, 0.78], motesRgb),
        motes(24, [0.4, 0.95, 0.12, 0.88], motesRgb),
      )
    } else if (next === 'spotlight') {
      const cone = lightCone([0.65, 0.33], [0.62, 1.05], 0.13, -0.5, [236, 226, 205], 0.75)
      g.add(cone, rain(80, [0.78, 1.06], 0.92, 0), motes(70, [0.52, 0.76, 0.36, 0.95], motesRgb))
      tick = (t) => {
        cone.rotation.z = Math.sin(t * 0.45) * 0.022
      }
    } else if (next) {
      g.add(motes(40, [0.15, 0.92, 0.15, 0.88], motesRgb))
    }
    if (next) g.add(fog(FOG[next]))
    return { g, tick }
  }

  function disposeGroup() {
    if (!group) return
    scene.remove(group)
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose()
        ;(obj.material as THREE.Material).dispose()
      }
    })
    group = null
    update = null
  }

  function rebuild(fade: boolean) {
    disposeGroup()
    const { g, tick } = build(atmosphere)
    group = g
    update = tick
    scene.add(g)
    if (fade) fadeStart = -1
  }

  return {
    resize(w, h, dpr) {
      width = Math.max(1, w)
      height = Math.max(1, h)
      const ratio = Math.min(dpr || 1, 1.5)
      renderer.setPixelRatio(ratio)
      renderer.setSize(width, height, false)
      shared.uPixelRatio.value = ratio
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      rebuild(false)
    },
    setAtmosphere(next) {
      if (next === atmosphere && group) return
      atmosphere = next
      rebuild(true)
    },
    setPointer(nx, ny) {
      pointer.set(nx, ny)
    },
    render(t) {
      const dt = lastTime ? Math.min(t - lastTime, 0.05) : 0.016
      lastTime = t
      if (fadeStart < 0) fadeStart = t
      shared.uTime.value = t
      // Matches the DOM crossfade, which runs at 2.5 x the motion duration.
      shared.uFade.value = Math.min(1, (t - fadeStart) / 1.2)
      // Camera translation only: near layers slide further than far ones, against the art.
      camera.position.x += (pointer.x * 0.14 - camera.position.x) * Math.min(1, dt * 3)
      camera.position.y += (-pointer.y * 0.08 - camera.position.y) * Math.min(1, dt * 3)
      update?.(t, dt)
      renderer.render(scene, camera)
    },
    clear() {
      renderer.clear()
    },
    dispose() {
      disposeGroup()
      renderer.dispose()
    },
  }
}
