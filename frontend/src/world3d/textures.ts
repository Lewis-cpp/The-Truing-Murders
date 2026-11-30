// Procedural PBR maps drawn on off-screen canvases once at start-up: no texture downloads.
// Each surface gets albedo + bump + roughness (and emissive for screens); results are cached.
import * as THREE from 'three'

type Ctx = CanvasRenderingContext2D

/** Deterministic noise so every visit draws the same building. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function canvas(size: number, draw: (ctx: Ctx, size: number) => void): HTMLCanvasElement {
  const el = document.createElement('canvas')
  el.width = el.height = size
  const ctx = el.getContext('2d')!
  draw(ctx, size)
  return el
}

function speckle(ctx: Ctx, size: number, seed: number, count: number, alpha: number, maxR = 1.6) {
  const r = rng(seed)
  for (let i = 0; i < count; i++) {
    const v = Math.floor(r() * 255)
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * r()})`
    ctx.beginPath()
    ctx.arc(r() * size, r() * size, 0.4 + r() * maxR, 0, Math.PI * 2)
    ctx.fill()
  }
}

function tex(el: HTMLCanvasElement, color: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(el)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 4
  if (color) t.colorSpace = THREE.SRGBColorSpace
  return t
}

export type Surface =
  | 'concrete'
  | 'wallPanel'
  | 'greenPaint'
  | 'terrazzo'
  | 'carpet'
  | 'laminate'
  | 'raised'
  | 'floorConcrete'
  | 'ceiling'
  | 'metal'
  | 'darkMetal'
  | 'wood'
  | 'cardboard'
  | 'leather'
  | 'paper'
  | 'sealTape'
  | 'rack'

interface Recipe {
  base: string
  /** Draws grain/detail in grey over the base for the albedo, and alone for the bump. */
  detail: (ctx: Ctx, size: number) => void
  roughness: number
  metalness?: number
  bumpScale?: number
}

const recipes: Record<Surface, Recipe> = {
  concrete: {
    base: '#5b5f63',
    detail: (c, s) => {
      speckle(c, s, 11, 2400, 0.25)
      c.fillStyle = 'rgba(0,0,0,0.25)'
      c.fillRect(0, s * 0.62, s, 2)
    },
    roughness: 0.86,
    bumpScale: 1.4,
  },
  wallPanel: {
    base: '#4a4640',
    detail: (c, s) => {
      speckle(c, s, 12, 900, 0.12)
      c.fillStyle = 'rgba(0,0,0,0.35)'
      for (let x = 0; x < s; x += s / 4) c.fillRect(x, 0, 2, s)
    },
    roughness: 0.6,
  },
  greenPaint: {
    base: '#4d5a4f',
    detail: (c, s) => speckle(c, s, 13, 1400, 0.1),
    roughness: 0.78,
  },
  terrazzo: {
    base: '#3e4144',
    detail: (c, s) => {
      speckle(c, s, 21, 3200, 0.55, 2.4)
      c.fillStyle = 'rgba(20,20,20,0.6)'
      c.fillRect(0, 0, s, 2)
      c.fillRect(0, 0, 2, s)
    },
    roughness: 0.32,
    bumpScale: 0.6,
  },
  carpet: {
    base: '#3a2a20',
    detail: (c, s) => {
      const r = rng(31)
      for (let y = 0; y < s; y += 2)
        for (let x = 0; x < s; x += 2) {
          const v = 40 + ((x + y) % 4 === 0 ? 30 : 0) + r() * 30
          c.fillStyle = `rgba(${v},${v},${v},0.25)`
          c.fillRect(x, y, 2, 2)
        }
    },
    roughness: 0.97,
    bumpScale: 2,
  },
  laminate: {
    base: '#77736b',
    detail: (c, s) => {
      const r = rng(41)
      for (let y = 0; y < s; y += s / 8) {
        c.fillStyle = `rgba(0,0,0,${0.08 + r() * 0.1})`
        c.fillRect(0, y, s, s / 8)
        c.fillStyle = 'rgba(0,0,0,0.45)'
        c.fillRect(0, y, s, 1.5)
        c.fillRect(r() * s, y, 1.5, s / 8)
      }
      speckle(c, s, 42, 600, 0.08)
    },
    roughness: 0.55,
  },
  raised: {
    base: '#2b2f35',
    detail: (c, s) => {
      c.fillStyle = 'rgba(0,0,0,0.6)'
      c.fillRect(0, 0, s, 3)
      c.fillRect(0, 0, 3, s)
      c.fillStyle = 'rgba(255,255,255,0.08)'
      for (let y = 16; y < s; y += 20) for (let x = 16; x < s; x += 20) c.fillRect(x, y, 4, 4)
    },
    roughness: 0.48,
    metalness: 0.35,
  },
  floorConcrete: {
    base: '#4b4c4d',
    detail: (c, s) => {
      speckle(c, s, 51, 2000, 0.25)
      const r = rng(52)
      for (let i = 0; i < 6; i++) {
        const g = c.createRadialGradient(r() * s, r() * s, 0, r() * s, r() * s, s * 0.3)
        g.addColorStop(0, 'rgba(0,0,0,0.22)')
        g.addColorStop(1, 'rgba(0,0,0,0)')
        c.fillStyle = g
        c.fillRect(0, 0, s, s)
      }
    },
    roughness: 0.8,
  },
  ceiling: {
    base: '#55575a',
    detail: (c, s) => {
      speckle(c, s, 61, 1600, 0.15, 1)
      c.fillStyle = 'rgba(0,0,0,0.5)'
      c.fillRect(0, 0, s, 3)
      c.fillRect(0, 0, 3, s)
    },
    roughness: 0.92,
  },
  metal: {
    base: '#8a8e93',
    detail: (c, s) => {
      const r = rng(71)
      for (let y = 0; y < s; y++) {
        const v = Math.floor(100 + r() * 120)
        c.fillStyle = `rgba(${v},${v},${v},0.18)`
        c.fillRect(0, y, s, 1)
      }
    },
    roughness: 0.36,
    metalness: 0.85,
    bumpScale: 0.3,
  },
  darkMetal: {
    base: '#33373c',
    detail: (c, s) => speckle(c, s, 72, 1200, 0.12, 1),
    roughness: 0.5,
    metalness: 0.7,
  },
  wood: {
    base: '#4a2f1e',
    detail: (c, s) => {
      const r = rng(81)
      for (let y = 0; y < s; y += 1) {
        const wave = Math.sin(y * 0.09 + Math.sin(y * 0.013) * 4)
        c.fillStyle = `rgba(0,0,0,${0.08 + 0.1 * wave + r() * 0.05})`
        c.fillRect(0, y, s, 1)
      }
    },
    roughness: 0.48,
  },
  cardboard: {
    base: '#8c7250',
    detail: (c, s) => {
      speckle(c, s, 91, 1800, 0.18, 1)
      c.fillStyle = 'rgba(0,0,0,0.12)'
      for (let x = 0; x < s; x += 6) c.fillRect(x, 0, 1, s)
    },
    roughness: 0.9,
  },
  leather: {
    base: '#2a1d17',
    detail: (c, s) => speckle(c, s, 101, 3000, 0.2, 1.2),
    roughness: 0.55,
    bumpScale: 1,
  },
  paper: {
    base: '#d9d2c2',
    detail: (c, s) => {
      speckle(c, s, 111, 500, 0.06, 1)
      c.fillStyle = 'rgba(40,40,60,0.28)'
      for (let y = s * 0.12; y < s; y += s / 14) c.fillRect(s * 0.08, y, s * 0.84, 1.2)
    },
    roughness: 0.92,
  },
  sealTape: {
    base: '#d8d2c4',
    detail: (c, s) => {
      c.fillStyle = 'rgba(150,30,25,0.9)'
      for (let x = -s; x < s * 2; x += s / 4) {
        c.beginPath()
        c.moveTo(x, 0)
        c.lineTo(x + s / 8, 0)
        c.lineTo(x + s / 8 + s, s)
        c.lineTo(x + s, s)
        c.fill()
      }
    },
    roughness: 0.7,
  },
  rack: {
    base: '#1b1e22',
    detail: (c, s) => {
      c.fillStyle = 'rgba(255,255,255,0.06)'
      for (let y = 0; y < s; y += s / 16) c.fillRect(0, y, s, 2)
      c.fillStyle = 'rgba(0,0,0,0.5)'
      for (let y = 4; y < s; y += 6) for (let x = 4; x < s; x += 6) c.fillRect(x, y, 2, 2)
    },
    roughness: 0.42,
    metalness: 0.6,
  },
}

const cache = new Map<string, THREE.Material>()

/** A shared PBR material for a surface. Geometry carries world-scaled UVs (see box helpers),
 *  so one material tiles correctly on a short shelf and a long corridor wall alike. */
export function surfaceMaterial(kind: Surface): THREE.MeshStandardMaterial {
  const hit = cache.get(kind)
  if (hit) return hit as THREE.MeshStandardMaterial
  const recipe = recipes[kind]
  const size = 256
  const albedo = canvas(size, (c, s) => {
    c.fillStyle = recipe.base
    c.fillRect(0, 0, s, s)
    recipe.detail(c, s)
  })
  const bump = canvas(size, (c, s) => {
    c.fillStyle = '#808080'
    c.fillRect(0, 0, s, s)
    recipe.detail(c, s)
  })
  // Roughness varies a little with the grain, which keeps wet floors from looking plastic.
  const rough = canvas(size, (c, s) => {
    const v = Math.round(recipe.roughness * 255)
    c.fillStyle = `rgb(${v},${v},${v})`
    c.fillRect(0, 0, s, s)
    speckle(c, s, 7, 900, 0.25, 3)
  })
  const material = new THREE.MeshStandardMaterial({
    map: tex(albedo, true),
    bumpMap: tex(bump, false),
    bumpScale: recipe.bumpScale ?? 0.8,
    roughnessMap: tex(rough, false),
    roughness: 1,
    metalness: recipe.metalness ?? 0,
  })
  cache.set(kind, material)
  return material
}

/** A glowing screen: dark glass with UI rows in the given tint. */
export function screenMaterial(tint: string, rows = 9, seed = 1): THREE.MeshStandardMaterial {
  const key = `screen:${tint}:${rows}:${seed}`
  const hit = cache.get(key)
  if (hit) return hit as THREE.MeshStandardMaterial
  const r = rng(seed)
  const el = canvas(128, (c, s) => {
    c.fillStyle = '#05080c'
    c.fillRect(0, 0, s, s)
    c.fillStyle = tint
    c.globalAlpha = 0.9
    c.fillRect(8, 8, s * 0.5, 6)
    c.globalAlpha = 0.55
    for (let i = 0; i < rows; i++) c.fillRect(8, 22 + i * ((s - 30) / rows), 10 + r() * (s - 30), 3)
    c.globalAlpha = 0.12
    for (let y = 0; y < s; y += 3) c.fillRect(0, y, s, 1)
  })
  const map = tex(el, true)
  const material = new THREE.MeshStandardMaterial({
    color: 0x0a0d10,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 1.6,
    roughness: 0.18,
    metalness: 0.1,
  })
  cache.set(key, material)
  return material
}

/** Rows of status LEDs on a rack front. */
export function ledMaterial(seed: number): THREE.MeshStandardMaterial {
  const key = `led:${seed}`
  const hit = cache.get(key)
  if (hit) return hit as THREE.MeshStandardMaterial
  const r = rng(seed)
  const colors = ['#ff3b30', '#3fa7ff', '#31e07a', '#31e07a', '#31e07a']
  const el = canvas(128, (c, s) => {
    c.fillStyle = '#000'
    c.fillRect(0, 0, s, s)
    for (let y = 6; y < s; y += 8)
      for (let x = 6; x < s * 0.45; x += 7) {
        if (r() < 0.55) continue
        c.fillStyle = colors[Math.floor(r() * colors.length)]
        c.fillRect(x, y, 3, 2)
      }
  })
  const base = surfaceMaterial('rack')
  const material = base.clone()
  material.emissive = new THREE.Color(0xffffff)
  material.emissiveMap = tex(el, true)
  material.emissiveIntensity = 2.2
  cache.set(key, material)
  return material
}

/** A door plate or sign: light text on a dark plate. */
export function labelMaterial(text: string, tint = '#e6e2d8'): THREE.MeshStandardMaterial {
  const key = `label:${text}:${tint}`
  const hit = cache.get(key)
  if (hit) return hit as THREE.MeshStandardMaterial
  const el = document.createElement('canvas')
  el.width = 256
  el.height = 96
  const c = el.getContext('2d')!
  c.fillStyle = '#16191d'
  c.fillRect(0, 0, 256, 96)
  c.strokeStyle = 'rgba(230,220,200,0.35)'
  c.strokeRect(4, 4, 248, 88)
  c.fillStyle = tint
  c.font = '600 38px "PingFang SC","Noto Sans SC",sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(text, 128, 50)
  const material = new THREE.MeshStandardMaterial({
    map: tex(el, true),
    emissive: 0xffffff,
    emissiveMap: tex(el, true),
    emissiveIntensity: 0.35,
    roughness: 0.5,
  })
  cache.set(key, material)
  return material
}

/** Rain running down glass: a mostly transparent sheet with streaks. */
export function rainGlassTexture(): THREE.CanvasTexture {
  const r = rng(131)
  const el = canvas(256, (c, s) => {
    c.clearRect(0, 0, s, s)
    for (let i = 0; i < 140; i++) {
      const x = r() * s
      const y = r() * s
      const len = 6 + r() * 34
      c.strokeStyle = `rgba(200,215,235,${0.15 + r() * 0.35})`
      c.lineWidth = 0.6 + r() * 1.2
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x + (r() - 0.5) * 3, y + len)
      c.stroke()
    }
  })
  return tex(el, true)
}

export function disposeTextures() {
  for (const material of cache.values()) {
    const m = material as THREE.MeshStandardMaterial
    for (const t of [m.map, m.bumpMap, m.roughnessMap, m.emissiveMap]) t?.dispose()
    m.dispose()
  }
  cache.clear()
}
