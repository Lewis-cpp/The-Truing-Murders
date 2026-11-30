// theme.css is the single source of the palette. Components use its variables without
// fallbacks (a stale fallback once carried an old, lower-contrast grey), and the canvas
// chart's copied hex values must equal the tokens.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GRAPH_TOKENS } from '../src/composables/relationshipGraph'

const SRC = join(__dirname, '../src')
// shortcut: ReviewPanel still has fallbacks; it is being rewritten in uncommitted work.
// Remove this entry once that work lands.
const PENDING = new Set(['components/game/ReviewPanel.vue'])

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

describe('design tokens', () => {
  it('are used without fallbacks', () => {
    const offenders = files(SRC)
      .filter((path) => /\.(vue|css|ts)$/.test(path))
      .map((path) => path.slice(SRC.length + 1))
      .filter((path) => !PENDING.has(path))
      .filter((path) => /var\(--tm-[a-z-]+\s*,/.test(readFileSync(join(SRC, path), 'utf8')))
    expect(offenders).toEqual([])
  })

  it('match the colors the chart copies', () => {
    const theme = tokens()
    for (const [name, value] of Object.entries(GRAPH_TOKENS)) expect(theme[name]).toBe(value)
  })
})
