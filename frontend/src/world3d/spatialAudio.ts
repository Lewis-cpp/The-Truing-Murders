// Tactile sounds synthesised with Web Audio, so they add nothing to the download: footsteps
// that differ by floor, the torch click, door hinges and lock buzzers, terminal keys. They
// follow the shared mute and volume settings and stay silent without an AudioContext.
import { useAudio } from '../composables/useAudio'
import type { Surface } from './floorplan'

export type Cue = 'step' | 'torch' | 'doorOpen' | 'locked' | 'unlock' | 'key'
export type BootCue = 'bootScan' | 'bootReveal' | 'bootDissolve'

let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null

function context(): AudioContext | null {
  if (ctx) return ctx
  if (typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)) return null
  const Ctor = window.AudioContext
  if (!Ctor) return null
  ctx = new Ctor()
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return ctx
}

function envelope(
  c: AudioContext,
  peak: number,
  attack: number,
  decay: number,
  at = c.currentTime,
) {
  const gain = c.createGain()
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay)
  gain.connect(c.destination)
  return gain
}

function burst(
  c: AudioContext,
  out: AudioNode,
  filter: BiquadFilterType,
  freq: number,
  length: number,
  at = c.currentTime,
) {
  const src = c.createBufferSource()
  src.buffer = noise
  const f = c.createBiquadFilter()
  f.type = filter
  f.frequency.value = freq
  src.connect(f).connect(out)
  src.start(at, Math.random() * 0.3, length)
}

function tone(
  c: AudioContext,
  out: AudioNode,
  type: OscillatorType,
  from: number,
  to: number,
  length: number,
  at = c.currentTime,
) {
  const osc = c.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(from, at)
  osc.frequency.exponentialRampToValueAtTime(to, at + length)
  osc.connect(out)
  osc.start(at)
  osc.stop(at + length + 0.02)
}

export function playCue(cue: Cue, surface: Surface = 'terrazzo') {
  const audio = useAudio()
  if (audio.muted.value || audio.volume.value <= 0 || !audio.unlocked.value) return
  const c = context()
  if (!c) return
  if (c.state === 'suspended') void c.resume().catch(() => undefined)
  const v = audio.volume.value
  const t = c.currentTime
  switch (cue) {
    case 'step': {
      // Carpet swallows the step; hard floors give a short bright tap.
      const soft = surface === 'carpet'
      const out = envelope(c, (soft ? 0.12 : 0.09) * v, 0.004, soft ? 0.12 : 0.06)
      burst(
        c,
        out,
        soft ? 'lowpass' : 'bandpass',
        (soft ? 320 : 1500) * (0.9 + Math.random() * 0.2),
        0.14,
      )
      break
    }
    case 'torch':
      tone(c, envelope(c, 0.08 * v, 0.001, 0.025), 'square', 2600, 1800, 0.02)
      break
    case 'doorOpen':
      tone(c, envelope(c, 0.16 * v, 0.02, 0.4), 'sine', 120, 62, 0.42)
      burst(c, envelope(c, 0.05 * v, 0.05, 0.35), 'bandpass', 700, 0.4)
      break
    case 'locked':
      tone(c, envelope(c, 0.08 * v, 0.005, 0.09, t), 'square', 220, 210, 0.09, t)
      tone(c, envelope(c, 0.08 * v, 0.005, 0.09, t + 0.16), 'square', 220, 210, 0.09, t + 0.16)
      break
    case 'unlock':
      tone(c, envelope(c, 0.07 * v, 0.005, 0.18, t), 'sine', 880, 880, 0.18, t)
      tone(c, envelope(c, 0.07 * v, 0.005, 0.26, t + 0.12), 'sine', 1320, 1320, 0.26, t + 0.12)
      break
    case 'key':
      tone(c, envelope(c, 0.05 * v, 0.002, 0.04), 'sine', 1250, 1200, 0.04)
      break
  }
}

export async function resumeBootAudio() {
  const audio = useAudio()
  if (audio.muted.value || audio.volume.value <= 0) return
  const c = context()
  if (c && c.state !== 'running') await c.resume().catch(() => undefined)
}

export function playBootCue(cue: BootCue): boolean {
  const audio = useAudio()
  const c = ctx
  // Keep the visual timeline moving if autoplay is blocked. Never queue cues on a
  // suspended clock, otherwise they would all sound at once after the first gesture.
  if (!c || c.state !== 'running' || audio.muted.value || audio.volume.value <= 0) return false
  const v = audio.volume.value * 1.35
  const t = c.currentTime
  switch (cue) {
    case 'bootScan':
      burst(c, envelope(c, 0.14 * v, 0.009, 0.11), 'bandpass', 2400, 0.15)
      tone(c, envelope(c, 0.09 * v, 0.01, 0.19), 'triangle', 190, 96, 0.2)
      break
    case 'bootReveal':
      tone(c, envelope(c, 0.17 * v, 0.025, 0.48), 'sine', 117, 78, 0.51)
      tone(c, envelope(c, 0.08 * v, 0.04, 0.46), 'triangle', 175, 117, 0.5)
      break
    case 'bootDissolve':
      tone(c, envelope(c, 0.13 * v, 0.1, 0.49), 'sine', 131, 46, 0.59)
      burst(c, envelope(c, 0.09 * v, 0.07, 0.22, t + 0.32), 'bandpass', 860, 0.18, t + 0.32)
      break
  }
  return true
}

/** Steps fire by distance walked, not time, so a slow walk is a slow rhythm. */
export function createStepper(stride = 0.72) {
  let travelled = 0
  return (distance: number, surface: Surface) => {
    travelled += distance
    if (travelled >= stride) {
      travelled = 0
      playCue('step', surface)
    }
  }
}
