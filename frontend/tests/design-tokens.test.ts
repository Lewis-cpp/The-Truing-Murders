// theme.css is the single source of the palette. Components use its variables without
// fallbacks (a stale fallback once carried an old, lower-contrast grey), never write a
// token's colour as a raw hex/rgb value, and the canvas chart's copied hex values must equal
// the tokens. One-off scene lighting colours are art direction, not tokens, and stay raw.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GRAPH_TOKENS } from '../src/composables/relationshipGraph'

const SRC = join(__dirname, '../src')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

function tokens(): Record<string, string> {
  const css = readFileSync(join(SRC, 'styles/theme.css'), 'utf8')
  return Object.fromEntries(
    [...css.matchAll(/(--tm-[a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]),
  )
}

function sourceFiles(): string[] {
  return files(SRC)
    .filter((path) => /\.(vue|css|ts)$/.test(path))
    .map((path) => path.slice(SRC.length + 1).replaceAll('\\', '/'))
}

/** "r g b" of every hex token, e.g. "212 154 69" for --tm-amber. */
function tokenRgb(): Map<string, string> {
  const rgb = new Map<string, string>()
  for (const [name, value] of Object.entries(tokens())) {
    const hex = /^#([0-9a-f]{6})$/i.exec(value.trim())?.[1]
    if (!hex) continue
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))
    rgb.set(`${r} ${g} ${b}`, name)
  }
  return rgb
}

// The canvas chart cannot read CSS variables; its copies are checked against the tokens below.
const CANVAS_MIRRORS = new Set(['styles/theme.css', 'composables/relationshipGraph.ts'])

describe('design tokens', () => {
  it('are used without fallbacks', () => {
    const offenders = sourceFiles().filter((path) =>
      /var\(--tm-[a-z-]+\s*,/.test(readFileSync(join(SRC, path), 'utf8')),
    )
    expect(offenders).toEqual([])
  })

  it('are never written as raw colours', () => {
    const rgb = tokenRgb()
    const offenders: string[] = []
    for (const path of sourceFiles().filter((path) => !CANVAS_MIRRORS.has(path))) {
      const text = readFileSync(join(SRC, path), 'utf8')
      for (const m of text.matchAll(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/g)) {
        const name = rgb.get(`${m[1]} ${m[2]} ${m[3]}`)
        if (name) offenders.push(`${path}: ${m[0]} -> ${name}`)
      }
      for (const m of text.matchAll(/#([0-9a-f]{6})\b/gi)) {
        const hex = m[1]
        const key = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ')
        const name = rgb.get(key)
        if (name) offenders.push(`${path}: ${m[0]} -> ${name}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('match the colors the chart copies', () => {
    const theme = tokens()
    for (const [name, value] of Object.entries(GRAPH_TOKENS)) expect(theme[name]).toBe(value)
  })

  it('define all locked Dark Noir Tactile Dossier tokens', () => {
    const theme = tokens()
    const locked: Record<string, string> = {
      '--tm-ink': '#0f1319',
      '--tm-surface': '#121822',
      '--tm-paper': '#ece8df',
      '--tm-amber': '#d49a45',
      '--tm-crimson': '#c94a38',
      '--tm-crimson-text': '#e0705f',
      '--tm-crimson-solid': '#a83a2b',
      '--tm-text-muted': '#9aa5b5',
      '--tm-border': 'rgba(201, 184, 150, 0.22)',
      '--tm-parchment': '#e8dec8',
      '--tm-parchment-edge': '#d6c7a9',
      '--tm-parchment-muted': '#4a4134',
      '--tm-cork': '#171a20',
      '--tm-cork-elevated': '#1e232c',
      '--tm-tape': '#9e8763',
      '--tm-pin': '#b83227',
      '--tm-crimson-ink': '#8f251b',
      '--tm-shadow-paper': '0 10px 28px rgba(0, 0, 0, 0.48)',
      '--tm-shadow-polaroid': '0 8px 20px rgba(0, 0, 0, 0.55)',
    }
    expect(theme['--tm-motion-duration']).toBeDefined()
    for (const [name, value] of Object.entries(locked)) {
      expect(theme[name], name).toBe(value)
    }
  })

  it('maintain WCAG AA+ contrast for tactile dossier text/surface pairs', () => {
    const theme = tokens()
    const luminance = (hex: string) => {
      const rgb = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!
    }
    const contrast = (fg: string, bg: string) => {
      const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a)
      return (hi! + 0.05) / (lo! + 0.05)
    }

    const pairs: Array<[string, string, number]> = [
      ['--tm-ink', '--tm-parchment', 13],
      ['--tm-parchment-muted', '--tm-parchment', 7],
      ['--tm-crimson-ink', '--tm-parchment', 5.5],
      ['--tm-ink', '--tm-tape', 5],
      ['--tm-paper', '--tm-cork', 13],
      ['--tm-paper', '--tm-cork-elevated', 12],
      ['--tm-text-muted', '--tm-cork', 4.5],
      ['--tm-text-muted', '--tm-cork-elevated', 4.5],
      ['--tm-amber', '--tm-cork', 4.5],
      ['--tm-crimson-text', '--tm-cork', 4.5],
      ['--tm-crimson-text', '--tm-cork-elevated', 4.5],
    ]
    for (const [fg, bg, minRatio] of pairs) {
      expect(contrast(theme[fg]!, theme[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(minRatio)
    }
  })

  it('expose tactile utility classes in main.css with zero raw hex and motion-bound transitions', () => {
    const css = readFileSync(join(SRC, 'styles/main.css'), 'utf8')
    const requiredClasses = [
      '.tm-parchment-card',
      '.tm-torn-top',
      '.tm-torn-bottom',
      '.tm-cork-surface',
      '.tm-tape-label',
      '.tm-paperclip',
      '.tm-pushpin',
      '.tm-polaroid',
      '.tm-double-frame',
    ]
    for (const cls of requiredClasses) {
      expect(css, cls).toContain(cls)
    }
    // Zero raw hex values anywhere in main.css
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    // Every transition declaration in main.css must reference var(--tm-motion-duration)
    for (const match of css.matchAll(/transition\s*:([^;]+);/g)) {
      expect(match[1], match[0]).toContain('var(--tm-motion-duration)')
      expect(match[1], match[0]).not.toMatch(/\b\d+(?:\.\d+)?m?s\b/)
    }
    // Polaroid motion neutralized under prefers-reduced-motion
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.tm-polaroid[\s\S]*transform:\s*none/,
    )
  })
})
