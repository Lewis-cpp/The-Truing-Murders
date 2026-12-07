// Tactile sounds synthesised with Web Audio, so they add nothing to the download: footsteps
// that differ by floor, the torch click, door hinges and lock buzzers, terminal keys. They
// follow the shared mute and volume settings and stay silent without an AudioContext.
import { useAudio } from '../composables/useAudio'
import type { Surface } from './floorplan'

export type Cue = 'step' | 'torch' | 'doorOpen' | 'locked' | 'unlock' | 'key'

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
  output: AudioNode = c.destination,
) {
  const gain = c.createGain()
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay)
  gain.connect(output)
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

export function startBootSoundtrack(elapsedMs: number, titleAtMs: number, endsAtMs: number) {
  const audio = useAudio()
  const c = ctx
  // Align to the visuals after the browser allows audio, even if it takes a click.
  if (!c || c.state !== 'running' || audio.muted.value || audio.volume.value <= 0) return null
  const ignitionMs = 65
  const emberMs = 150
  if (elapsedMs >= endsAtMs) return null

  const now = c.currentTime
  const at = (timeMs: number) => now + Math.max(0, timeMs - elapsedMs) / 1000
  const end = at(endsAtMs)
  const mix = c.createGain()
  mix.gain.value = audio.volume.value * 1.35
  mix.connect(c.destination)

  if (elapsedMs < ignitionMs + 110) {
    const spark = at(ignitionMs)
    const catchTime = spark + 0.044
    burst(c, envelope(c, 0.29, 0.002, 0.04, spark, mix), 'bandpass', 3900, 0.055, spark)
    burst(c, envelope(c, 0.21, 0.009, 0.12, catchTime, mix), 'highpass', 1650, 0.16, catchTime)
  }

  if (elapsedMs < titleAtMs + 130) {
    const scan = at(titleAtMs)
    tone(c, envelope(c, 0.14, 0.018, 0.29, scan, mix), 'sine', 510, 1540, 0.31, scan)
    burst(c, envelope(c, 0.1, 0.014, 0.15, scan, mix), 'bandpass', 2800, 0.18, scan)
  }

  const embers = c.createBufferSource()
  embers.buffer = noise
  embers.loop = true
  const filter = c.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 3400
  filter.Q.value = 0.65
  const crackle = c.createGain()
  embers.connect(filter).connect(crackle).connect(mix)
  const start = at(emberMs)
  const sustain = Math.min(start + 0.13, start + (end - start) * 0.35)
  const fade = Math.max(sustain, end - 0.14)
  const bed = 0.034
  crackle.gain.setValueAtTime(0.0001, start)
  crackle.gain.linearRampToValueAtTime(bed, sustain)
  for (let pop = sustain + 0.11; pop + 0.055 < fade; pop += 0.12 + Math.random() * 0.34) {
    crackle.gain.setValueAtTime(bed, pop)
    crackle.gain.linearRampToValueAtTime(0.067 + Math.random() * 0.04, pop + 0.006)
    crackle.gain.exponentialRampToValueAtTime(bed, pop + 0.048)
  }
  crackle.gain.setValueAtTime(bed, fade)
  crackle.gain.linearRampToValueAtTime(0.0001, end)
  embers.start(start)
  embers.stop(end)
  const disconnect = () => mix.disconnect()
  embers.onended = disconnect
  return () => {
    embers.onended = null
    embers.stop()
    disconnect()
  }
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
