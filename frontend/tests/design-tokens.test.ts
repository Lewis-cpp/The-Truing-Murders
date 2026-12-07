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
})
