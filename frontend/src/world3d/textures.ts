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
  const map = tex(el, true)
  const material = new THREE.MeshStandardMaterial({
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.35,
    roughness: 0.5,
  })
  cache.set(key, material)
  return material
}

const portraitCache = new Map<string, Promise<THREE.CanvasTexture | null>>()
let shadowTex: THREE.CanvasTexture | null = null

/** Soft radial floor contact shadow for grounding 2.5D portrait figures in the corridor. */
export function floorShadowTexture(): THREE.CanvasTexture {
  if (shadowTex) return shadowTex
  const el = canvas(128, (c, s) => {
    const g = c.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2)
    g.addColorStop(0, 'rgba(4, 6, 10, 0.72)')
    g.addColorStop(0.55, 'rgba(4, 6, 10, 0.34)')
    g.addColorStop(1, 'rgba(4, 6, 10, 0)')
    c.fillStyle = g
    c.fillRect(0, 0, s, s)
  })
  shadowTex = new THREE.CanvasTexture(el)
  shadowTex.colorSpace = THREE.SRGBColorSpace
  return shadowTex
}

/** Position-aware smooth-gradient flood-fill background removal for painted portraits on
 *  radial-lit dark slate studio backdrops: removes the entire top backlight gradient cleanly,
 *  protects dark suits/jackets via local edge barrier + torso slit closure + largest-component
 *  filtering, then shrinks the bust to human proportions over painted trousers and shoes that
 *  reach the floor. */
function processPortraitImage(img: HTMLImageElement, target: HTMLCanvasElement) {
  const maxW = 512
  const w = Math.min(maxW, img.naturalWidth || maxW)
  const bustH = Math.max(
    1,
    Math.round(w * ((img.naturalHeight || 682) / (img.naturalWidth || maxW))),
  )
  // Canvas = bust + 92% for legs, matching the 0.75 x 1.92m corridor plane's aspect.
  const extH = Math.round(bustH * 0.92)
  const h = bustH + extH
  target.width = w
  target.height = h
  const ctx = target.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, bustH)

  const bustData = ctx.getImageData(0, 0, w, bustH)
  const d = bustData.data
  const total = w * bustH

  // Precompute position-aware background ceiling (studio backlight sits strictly top-center)
  // and local 3x3 color contrast barrier so flood-fill never leaks into painted cloth or hair.
  const maxR = new Float32Array(total)
  const maxG = new Float32Array(total)
  const maxB = new Float32Array(total)
  const isBg = new Uint8Array(total)
  const nearBg = new Uint8Array(total)

  for (let y = 0; y < bustH; y++) {
    const ny = (y / bustH - 0.11) / 0.22
    const ny2 = ny * ny
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const nx = (x / w - 0.5) / 0.38
      const glow = Math.exp(-0.5 * (nx * nx + ny2))
      const mr = 10 + glow * 46
      const mg = 18 + glow * 54
      const mb = 27 + glow * 58
      maxR[i] = mr
      maxG[i] = mg
      maxB[i] = mb

      const p = i * 4
      const r = d[p]
      const g = d[p + 1]
      const b = d[p + 2]

      let edge = 0
      if (x > 0 && x + 1 < w) {
        const pl = (i - 1) * 4
        const pr = (i + 1) * 4
        edge =
          Math.abs(d[pr] - d[pl]) +
          Math.abs(d[pr + 1] - d[pl + 1]) +
          Math.abs(d[pr + 2] - d[pl + 2])
      }
      if (y > 0 && y + 1 < bustH) {
        const pu = (i - w) * 4
        const pd = (i + w) * 4
        const dy =
          Math.abs(d[pd] - d[pu]) +
          Math.abs(d[pd + 1] - d[pu + 1]) +
          Math.abs(d[pd + 2] - d[pu + 2])
        if (dy > edge) edge = dy
      }

      const outerEdgeDark = (x <= 14 || x >= w - 15) && r <= 18 && g <= 26 && b <= 36 && b >= r + 5
      if (
        outerEdgeDark ||
        (r <= mr &&
          g <= mg &&
          b <= mb &&
          b - r >= 10 &&
          b - r <= 30 &&
          g - r >= 3 &&
          b - g >= 5 &&
          edge <= 12)
      ) {
        isBg[i] = 1
      }
      if (r <= mr + 5 && g <= mg + 5 && b <= mb + 5 && b - r >= 7 && g >= r + 1 && b >= g + 2) {
        nearBg[i] = 1
      }
    }
  }

  // Border-seeded 4-connected BFS (top + left + right edges; never bottom edge).
  const bg = new Uint8Array(total)
  const queue = new Int32Array(total)
  let head = 0
  let tail = 0
  const trySeed = (x: number, y: number) => {
    const idx = y * w + x
    if (!bg[idx] && isBg[idx]) {
      bg[idx] = 1
      queue[tail++] = idx
    }
  }
  for (let x = 0; x < w; x++) trySeed(x, 0)
  for (let y = 0; y < bustH; y++) {
    trySeed(0, y)
    trySeed(w - 1, y)
  }

  while (head < tail) {
    const cur = queue[head++]
    const cx = cur % w
    const cy = (cur - cx) / w
    const cp = cur * 4
    const cr = d[cp]
    const cg = d[cp + 1]
    const cb = d[cp + 2]
    const neighbors = [
      cx > 0 ? cur - 1 : -1,
      cx + 1 < w ? cur + 1 : -1,
      cy > 0 ? cur - w : -1,
      cy + 1 < bustH ? cur + w : -1,
    ]
    for (const next of neighbors) {
      if (next < 0 || bg[next] || !isBg[next]) continue
      const np = next * 4
      const diff = Math.abs(d[np] - cr) + Math.abs(d[np + 1] - cg) + Math.abs(d[np + 2] - cb)
      if (diff <= 7) {
        bg[next] = 1
        queue[tail++] = next
      }
    }
  }

  // Two-pixel cool-slate fringe cleanup along the cutout boundary.
  for (let pass = 0; pass < 2; pass++) {
    const grown = new Uint8Array(bg)
    for (let y = 1; y < bustH - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        if (bg[i] || !nearBg[i]) continue
        if (bg[i - 1] || bg[i + 1] || bg[i - w] || bg[i + w]) grown[i] = 1
      }
    }
    bg.set(grown)
  }

  // Keep only the largest connected foreground component (eliminates all floating backdrop grain).
  const keepLargest = (mask: Uint8Array) => {
    const visited = new Uint8Array(total)
    let bestCount = 0
    let bestSeed = -1
    for (let y = 0; y < bustH; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const start = y * w + x
        if (mask[start] || visited[start]) continue
        let qh = 0
        let qt = 0
        queue[qt++] = start
        visited[start] = 1
        while (qh < qt) {
          const cur = queue[qh++]
          const cx = cur % w
          const cy = (cur - cx) / w
          if (cx > 0 && !mask[cur - 1] && !visited[cur - 1]) {
            visited[cur - 1] = 1
            queue[qt++] = cur - 1
          }
          if (cx + 1 < w && !mask[cur + 1] && !visited[cur + 1]) {
            visited[cur + 1] = 1
            queue[qt++] = cur + 1
          }
          if (cy > 0 && !mask[cur - w] && !visited[cur - w]) {
            visited[cur - w] = 1
            queue[qt++] = cur - w
          }
          if (cy + 1 < bustH && !mask[cur + w] && !visited[cur + w]) {
            visited[cur + w] = 1
            queue[qt++] = cur + w
          }
        }
        if (qt > bestCount) {
          bestCount = qt
          bestSeed = start
        }
      }
    }

    const out = new Uint8Array(total)
    out.fill(1)
    if (bestSeed >= 0) {
      let qh = 0
      let qt = 0
      queue[qt++] = bestSeed
      out[bestSeed] = 0
      while (qh < qt) {
        const cur = queue[qh++]
        const cx = cur % w
        const cy = (cur - cx) / w
        if (cx > 0 && !mask[cur - 1] && out[cur - 1]) {
          out[cur - 1] = 0
          queue[qt++] = cur - 1
        }
        if (cx + 1 < w && !mask[cur + 1] && out[cur + 1]) {
          out[cur + 1] = 0
          queue[qt++] = cur + 1
        }
        if (cy > 0 && !mask[cur - w] && out[cur - w]) {
          out[cur - w] = 0
          queue[qt++] = cur - w
        }
        if (cy + 1 < bustH && !mask[cur + w] && out[cur + w]) {
          out[cur + w] = 0
          queue[qt++] = cur + w
        }
      }
    }
    return out
  }
  const cleanBg = keepLargest(bg)

  // Seal narrow interior shadow creases in dark lower-torso jackets (<= 42px wide / <= 26px tall).
  const lowerStart = Math.floor(bustH * 0.5)
  for (let y = lowerStart; y < bustH; y++) {
    let x = 0
    while (x < w) {
      if (!cleanBg[y * w + x]) {
        x++
        continue
      }
      const start = x
      while (x < w && cleanBg[y * w + x]) x++
      // Skip runs outside the central torso: there they bridge an arm-to-hip gap or backdrop noise.
      if (start > w * 0.22 && x < w * 0.78 && x - start <= 42) {
        for (let k = start; k < x; k++) cleanBg[y * w + k] = 0
      }
    }
  }
  for (let x = 0; x < w; x++) {
    let y = lowerStart
    while (y < bustH) {
      if (!cleanBg[y * w + x]) {
        y++
        continue
      }
      const start = y
      while (y < bustH && cleanBg[y * w + x]) y++
      if (start > lowerStart && y < bustH && y - start <= 26) {
        for (let k = start; k < y; k++) cleanBg[k * w + x] = 0
      }
    }
  }

  // Trim thin 1px protruding edge whiskers along the outer contour.
  for (let pass = 0; pass < 3; pass++) {
    const nextBg = new Uint8Array(cleanBg)
    for (let y = 1; y < bustH - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        if (cleanBg[i]) continue
        const fgNeighbors =
          (cleanBg[i - 1] ? 0 : 1) +
          (cleanBg[i + 1] ? 0 : 1) +
          (cleanBg[i - w] ? 0 : 1) +
          (cleanBg[i + w] ? 0 : 1)
        if (fgNeighbors <= 1) nextBg[i] = 1
      }
    }
    cleanBg.set(nextBg)
  }

  // Open the mask (erode then dilate 4px) to drop thin streaks the crease sealing bridged to the contour.
  const opened = new Uint8Array(cleanBg)
  for (let pass = 0; pass < 8; pass++) {
    const eroding = pass < 4
    const prev = new Uint8Array(opened)
    for (let y = 1; y < bustH - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        if (eroding ? prev[i] : !prev[i] || cleanBg[i]) continue
        const touch = eroding
          ? prev[i - 1] || prev[i + 1] || prev[i - w] || prev[i + w]
          : !prev[i - 1] || !prev[i + 1] || !prev[i - w] || !prev[i + w]
        if (touch) opened[i] = eroding ? 1 : 0
      }
    }
  }
  cleanBg.set(keepLargest(opened))

  // Build smooth feathered alpha for the upper bust.
  let alpha = new Float32Array(total)
  for (let i = 0; i < total; i++) alpha[i] = cleanBg[i] ? 0 : 255
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(alpha)
    for (let y = 1; y < bustH - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        const a = alpha[i]
        if (a === alpha[i - 1] && a === alpha[i + 1] && a === alpha[i - w] && a === alpha[i + w])
          continue
        next[i] =
          (alpha[i - w - 1] +
            alpha[i - w] * 2 +
            alpha[i - w + 1] +
            alpha[i - 1] * 2 +
            a * 4 +
            alpha[i + 1] * 2 +
            alpha[i + w - 1] +
            alpha[i + w] * 2 +
            alpha[i + w + 1]) /
          16
      }
    }
    alpha = next
  }

  // Find the head's horizontal centre near the crown so a single hanging arm never drags the
  // pelvis off the spine, then measure the bottom torso span around that axis.
  const headMids: number[] = []
  const midX = Math.floor(w * 0.5)
  for (let y = Math.floor(bustH * 0.12); y < Math.floor(bustH * 0.22); y++) {
    if (alpha[y * w + midX] <= 128) continue
    let hl = midX
    let hr = midX
    while (hl > 0 && alpha[y * w + hl - 1] > 128) hl--
    while (hr + 1 < w && alpha[y * w + hr + 1] > 128) hr++
    if (hr - hl > w * 0.15) headMids.push((hl + hr) * 0.5)
  }
  headMids.sort((a, b) => a - b)
  const rawSpine = headMids.length ? headMids[Math.floor(headMids.length / 2)] : w * 0.5
  const spineX = Math.max(w * 0.46, Math.min(w * 0.54, rawSpine))

  const lefts: number[] = []
  const rights: number[] = []
  for (let y = Math.max(0, bustH - 14); y < bustH - 2; y++) {
    let l = -1
    let r = -1
    for (let x = 0; x < w; x++) {
      if (alpha[y * w + x] > 128) {
        l = x
        break
      }
    }
    for (let x = w - 1; x >= 0; x--) {
      if (alpha[y * w + x] > 128) {
        r = x
        break
      }
    }
    if (l >= 0 && r > l + w * 0.25) {
      lefts.push(l)
      rights.push(r)
    }
  }
  lefts.sort((a, b) => a - b)
  rights.sort((a, b) => a - b)
  const waistL = lefts.length ? lefts[Math.floor(lefts.length / 2)] : Math.floor(w * 0.24)
  const waistR = rights.length ? rights[Math.floor(rights.length / 2)] : Math.floor(w * 0.76)
  const leftSpan = Math.max(0, spineX - waistL)
  const rightSpan = Math.max(0, waistR - spineX)
  // When one arm is raised and the other hangs beside the hip, the narrower side is the true hip.
  const torsoHalf =
    Math.abs(leftSpan - rightSpan) > w * 0.05
      ? Math.min(leftSpan, rightSpan)
      : (leftSpan + rightSpan) * 0.5
  const waistCenter = spineX
  const waistHalf = Math.max(w * 0.19, Math.min(w * 0.31, torsoHalf * 0.92))

  // The portraits carry a warm studio backlight rim. Darken the outer 3px and turn saturated
  // orange within 10px cool, so the figure reads as lit by the corridor, not pasted in.
  let edge = new Uint8Array(total)
  for (let i = 0; i < total; i++) edge[i] = alpha[i] < 250 ? 1 : 0
  const edgeDist = new Uint8Array(total)
  for (let pass = 1; pass <= 10; pass++) {
    const grown = new Uint8Array(edge)
    for (let y = 1; y < bustH - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        if (edge[i]) continue
        if (edge[i - 1] || edge[i + 1] || edge[i - w] || edge[i + w]) {
          grown[i] = 1
          edgeDist[i] = pass
        }
      }
    }
    edge = grown
  }

  // Proportions: the portraits are cropped at the upper hip, ~3.5 head-heights below the crown,
  // and painted broad (shoulders ~2.8 heads). Shrink the bust and give it 4.3 heads of leg so the
  // figure stands ~8 heads tall with trousers as wide as the hips they hang from.
  const pxm = h / 1.92
  const s = 0.9
  const legH = Math.round(bustH * 0.24 * s * 4.3)
  const floorY = h - 4
  const bustBottom = floorY - legH
  const bustTop = bustBottom - bustH * s
  const ox = (w - w * s) / 2
  const cx = ox + waistCenter * s
  const hipHalf = Math.min(0.185 * pxm, Math.max(0.15 * pxm, waistHalf * s * 0.95))

  // Ease the bottom 12% of the bust into the trouser tone. Beside the hips the hem fades out over
  // a rounded corner; over the hips it stays opaque and the trousers continue underneath.
  const shadeStart = Math.floor(bustH * 0.88)
  const hipL = waistCenter - hipHalf / s
  const hipR = waistCenter + hipHalf / s
  const featherRows = 14
  for (let y = 0; y < bustH; y++) {
    const shadeT = y > shadeStart ? (y - shadeStart) / Math.max(1, bustH - shadeStart) : 0
    const shadeMix = Math.pow(shadeT, 1.5) * 0.55
    const botDist = bustH - 1 - y
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const p = i * 4
      const lum = d[p] * 0.3 + d[p + 1] * 0.55 + d[p + 2] * 0.15
      if (alpha[i] < 250 || (edgeDist[i] && edgeDist[i] <= 3)) {
        const k = alpha[i] < 250 ? 0.5 : 0.5 + edgeDist[i] * 0.14
        d[p] = Math.round((d[p] * 0.4 + lum * 0.6) * k)
        d[p + 1] = Math.round((d[p + 1] * 0.4 + lum * 0.6) * k)
        d[p + 2] = Math.round((d[p + 2] * 0.4 + lum * 0.6) * k * 1.08)
      } else if (edgeDist[i] && d[p] > 40 && d[p] - d[p + 2] > d[p] * 0.5) {
        d[p] = Math.round(lum * 0.7)
        d[p + 1] = Math.round(lum * 0.76)
        d[p + 2] = Math.round(lum * 0.86)
      }
      const outside = x < hipL ? hipL - x : x > hipR ? x - hipR : 0
      const localShade =
        outside > 16 ? shadeMix * Math.max(0.25, 1 - (outside - 16) / 36) : shadeMix
      if (localShade > 0) {
        d[p] = Math.round(d[p] * (1 - localShade) + 24 * localShade)
        d[p + 1] = Math.round(d[p + 1] * (1 - localShade) + 27 * localShade)
        d[p + 2] = Math.round(d[p + 2] * (1 - localShade) + 34 * localShade)
      }
      const rows = outside > 0 ? featherRows + Math.min(24, outside * 0.5) : 3
      d[p + 3] = Math.round(alpha[i] * Math.min(1, botDist / rows))
    }
  }

  const bustCanvas = document.createElement('canvas')
  bustCanvas.width = w
  bustCanvas.height = bustH
  const bustCtx = bustCanvas.getContext('2d')
  if (bustCtx) bustCtx.putImageData(bustData, 0, 0)

  const hipY = bustBottom - 30
  const crotchY = bustBottom + 0.08 * pxm
  const kneeY = bustBottom + legH * 0.5
  const ankleY = floorY - 0.07 * pxm
  const kneeOuter = hipHalf * 0.8
  const ankleOuter = hipHalf * 0.66
  const kneeInner = 0.006 * pxm
  const ankleInner = 0.028 * pxm
  const legPath = (side: number) => {
    const X = (dx: number) => cx + side * dx
    const p = new Path2D()
    p.moveTo(X(0), hipY)
    p.lineTo(X(hipHalf), hipY)
    p.bezierCurveTo(
      X(hipHalf * 1.03),
      crotchY + 20,
      X(kneeOuter * 1.06),
      kneeY - 90,
      X(kneeOuter),
      kneeY,
    )
    p.quadraticCurveTo(X(kneeOuter * 0.97), (kneeY + ankleY) / 2, X(ankleOuter), ankleY + 10)
    p.quadraticCurveTo(X((ankleOuter + ankleInner) / 2), ankleY + 16, X(ankleInner), ankleY + 8)
    p.quadraticCurveTo(X(kneeInner * 1.6), (kneeY + ankleY) / 2, X(kneeInner), kneeY)
    p.bezierCurveTo(X(kneeInner), kneeY - 100, X(2), crotchY + 20, X(0), crotchY)
    p.closePath()
    return p
  }

  ctx.clearRect(0, 0, w, h)
  ctx.lineCap = 'round'
  const r = rng(Math.round(waistCenter * 31 + waistHalf))
  for (const side of [-1, 1]) {
    // Leather shoe seen from the front, drawn first so the trouser break falls over its top.
    const shoeCx = cx + (side * (ankleInner + ankleOuter)) / 2 + side * 5
    const shoeW = (ankleOuter - ankleInner) * 0.6 + 4
    const shoeTop = ankleY - 4
    ctx.save()
    ctx.translate(shoeCx, 0)
    const leather = ctx.createLinearGradient(0, shoeTop, 0, floorY)
    leather.addColorStop(0, '#15181d')
    leather.addColorStop(1, '#08090c')
    ctx.fillStyle = leather
    ctx.beginPath()
    ctx.moveTo(-shoeW * 0.6, shoeTop)
    ctx.bezierCurveTo(-shoeW * 0.95, shoeTop + 8, -shoeW * 1.1, floorY - 6, -shoeW * 0.8, floorY)
    ctx.lineTo(shoeW * 0.8, floorY)
    ctx.bezierCurveTo(shoeW * 1.1, floorY - 6, shoeW * 0.95, shoeTop + 8, shoeW * 0.6, shoeTop)
    ctx.closePath()
    ctx.fill()
    const toe = ctx.createRadialGradient(
      side * 2,
      floorY - 11,
      1,
      side * 2,
      floorY - 11,
      shoeW * 0.55,
    )
    toe.addColorStop(0, 'rgba(175,182,198,0.3)')
    toe.addColorStop(1, 'rgba(175,182,198,0)')
    ctx.fillStyle = toe
    ctx.fillRect(-shoeW, shoeTop, shoeW * 2, floorY - shoeTop)
    ctx.fillStyle = 'rgba(80,84,94,0.5)'
    ctx.fillRect(-shoeW * 0.78, floorY - 3, shoeW * 1.56, 1.5)
    ctx.restore()

    const leg = legPath(side)
    ctx.save()
    ctx.clip(leg)
    // Base cloth: lit thigh falling into floor-level occlusion.
    const down = ctx.createLinearGradient(0, hipY, 0, floorY)
    down.addColorStop(0, '#282d37')
    down.addColorStop(0.5, '#20242d')
    down.addColorStop(1, '#14171d')
    ctx.fillStyle = down
    ctx.fillRect(0, hipY, w, floorY - hipY)
    // Cylinder shading: dark inner seam and outer flank, soft front highlight off-centre.
    const across = ctx.createLinearGradient(cx, 0, cx + side * hipHalf, 0)
    across.addColorStop(0, 'rgba(4,5,8,0.6)')
    across.addColorStop(0.22, 'rgba(4,5,8,0.08)')
    across.addColorStop(0.5, 'rgba(150,160,180,0.09)')
    across.addColorStop(0.8, 'rgba(4,5,8,0.15)')
    across.addColorStop(1, 'rgba(4,5,8,0.6)')
    ctx.fillStyle = across
    ctx.fillRect(0, hipY, w, floorY - hipY)
    // Shadow cast by the jacket hem onto the trouser tops.
    const hem = ctx.createLinearGradient(0, bustBottom - 6, 0, bustBottom + 40)
    hem.addColorStop(0, 'rgba(0,0,0,0.55)')
    hem.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = hem
    ctx.fillRect(0, bustBottom - 6, w, 46)
    // Painterly vertical brush grain.
    for (let i = 0; i < 60; i++) {
      const x = cx + side * r() * hipHalf
      const y0 = hipY + r() * (floorY - hipY) * 0.85
      ctx.strokeStyle =
        r() < 0.5 ? `rgba(120,130,150,${0.025 + r() * 0.04})` : `rgba(0,0,0,${0.05 + r() * 0.06})`
      ctx.lineWidth = 2 + r() * 4
      ctx.beginPath()
      ctx.moveTo(x, y0)
      ctx.lineTo(x + (r() - 0.5) * 4, y0 + 40 + r() * 140)
      ctx.stroke()
    }
    // Soft diagonal folds: drag lines from the inner thigh to the knee, a break above the shoe.
    const fold = (x0: number, y0: number, x1: number, y1: number, bend: number, a: number) => {
      for (const [lw, col] of [
        [9, `rgba(0,0,0,${a * 0.35})`],
        [4, `rgba(0,0,0,${a})`],
      ] as const) {
        ctx.strokeStyle = col
        ctx.lineWidth = lw
        ctx.beginPath()
        ctx.moveTo(cx + side * x0, y0)
        ctx.quadraticCurveTo(cx + side * (x0 + x1) * 0.5, (y0 + y1) / 2 + bend, cx + side * x1, y1)
        ctx.stroke()
      }
      ctx.strokeStyle = `rgba(150,160,180,${a * 0.25})`
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(cx + side * x0, y0 - 6)
      ctx.quadraticCurveTo(
        cx + side * (x0 + x1) * 0.5,
        (y0 + y1) / 2 + bend - 6,
        cx + side * x1,
        y1 - 6,
      )
      ctx.stroke()
    }
    fold(hipHalf * 0.15, crotchY + 10, hipHalf * 0.55, kneeY - 60, 6, 0.18)
    fold(kneeInner, kneeY - 6, kneeOuter * 0.7, kneeY + 10, -4, 0.14)
    fold(ankleInner + 4, ankleY - 18, ankleOuter - 6, ankleY - 10, 6, 0.28)
    ctx.restore()
    // Faint cool rim on the outer flank only, matching the dimmed bust edge.
    ctx.strokeStyle = 'rgba(120,135,160,0.1)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(cx + side * (hipHalf - 1), bustBottom + 10)
    ctx.bezierCurveTo(
      cx + side * hipHalf,
      crotchY + 20,
      cx + side * kneeOuter * 1.04,
      kneeY - 90,
      cx + side * (kneeOuter - 1),
      kneeY,
    )
    ctx.quadraticCurveTo(
      cx + side * kneeOuter * 0.96,
      (kneeY + ankleY) / 2,
      cx + side * (ankleOuter - 1),
      ankleY + 8,
    )
    ctx.stroke()
  }

  // Composite the scaled bust over the trouser tops.
  ctx.drawImage(bustCanvas, ox, bustTop, w * s, bustH * s)
}

/** Loads a painted portrait .webp and keys out its dark slate backdrop into a clean
 *  transparent CanvasTexture for 2.5D corridor rendering. Cached by URL. */
export function portraitCutoutTexture(url: string): Promise<THREE.CanvasTexture | null> {
  const hit = portraitCache.get(url)
  if (hit) return hit
  const pending = new Promise<THREE.CanvasTexture | null>((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (portraitCache.get(url) !== pending) {
        resolve(null)
        return
      }
      try {
        const el = document.createElement('canvas')
        processPortraitImage(img, el)
        const texture = new THREE.CanvasTexture(el)
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = 4
        texture.minFilter = THREE.LinearMipmapLinearFilter
        texture.magFilter = THREE.LinearFilter
        resolve(texture)
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = url
  })
  portraitCache.set(url, pending)
  return pending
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
    for (const t of new Set([m.map, m.bumpMap, m.roughnessMap, m.emissiveMap])) t?.dispose()
    m.dispose()
  }
  cache.clear()
  for (const pending of portraitCache.values()) void pending.then((texture) => texture?.dispose())
  portraitCache.clear()
  shadowTex?.dispose()
  shadowTex = null
}
