import { inject, onBeforeUnmount, onMounted, provide, watch, type InjectionKey } from 'vue'
import { interactionGain, loadRecording, useAudio } from '../composables/useAudio'

type Cue = 'wood' | 'paper' | 'ink' | 'key' | 'stamp'
const soundKey: InjectionKey<(cue: Cue) => void> = Symbol('field sounds')
export const useFieldSound = () => inject(soundKey, () => {})

export function setupFieldAudio(room: number) {
  const audio = useAudio()
  let ctx: AudioContext | undefined,
    master: GainNode,
    effects: GainNode,
    bed: GainNode,
    noise: AudioBuffer
  let intro: number | undefined
  let tick: number | undefined
  const controller = new AbortController()
  const active = () => !document.hidden && !audio.muted.value && audio.volume.value > 0
  function sync() {
    if (!ctx) return
    const t = ctx.currentTime
    master.gain.setTargetAtTime(active() ? audio.volume.value : 0, t, 0.025)
    bed.gain.setTargetAtTime(audio.ambientEnabled.value ? 1 : 0, t, 0.08)
  }
  function tone(freq: number, level: number, length: number, delay = 0, dest = effects) {
    if (!ctx) return
    const t = ctx.currentTime + delay,
      osc = ctx.createOscillator(),
      g = ctx.createGain()
    osc.frequency.value = freq
    osc.connect(g).connect(dest)
    if (length) {
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(level, t + 0.004)
      g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    } else g.gain.value = level
    osc.start(t)
    if (length) osc.stop(t + length + 0.01)
  }
  function rustle(freq: number, level: number, length: number, delay = 0, dest = effects) {
    if (!ctx) return
    const t = ctx.currentTime + delay,
      src = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      g = ctx.createGain()
    src.buffer = noise
    filter.type = 'bandpass'
    filter.frequency.value = freq
    filter.Q.value = 0.9
    src.connect(filter).connect(g).connect(dest)
    src.loop = !length || length > 2
    if (length) {
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(level, t + Math.min(0.08, length * 0.17))
      g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    } else g.gain.value = level
    src.start(t, Math.random())
    if (length) src.stop(t + length + 0.01)
  }
  async function startClock(context: AudioContext) {
    const buffer = await loadRecording(
      context,
      `${import.meta.env.BASE_URL}audio/clock.ogg`,
      controller.signal,
    )
    if (!buffer || controller.signal.aborted) return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const gain = context.createGain()
    gain.gain.value = 0.75
    source.connect(gain).connect(bed)
    source.start()
  }
  function atmosphere() {
    if (!active() || !audio.ambientEnabled.value) return
    rustle(1410, 0.138, 0.76, 0, bed)
    rustle(2850, 0.087, 0.44, 0.19, bed)
    rustle(1070, 0.105, 0.66, 0.48, bed)
  }
  function resume() {
    if (ctx?.state === 'suspended') void ctx.resume().catch(() => {})
  }
  onMounted(() => {
    audio.setAmbientGain([1, 0.52, 0.25, 0.16][room])
    if (!window.AudioContext) return
    try {
      ctx = new AudioContext()
      master = ctx.createGain()
      master.gain.value = 0
      master.connect(ctx.destination)
      effects = ctx.createGain()
      effects.gain.value = interactionGain
      effects.connect(master)
      bed = ctx.createGain()
      bed.connect(master)
      noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate)
      const samples = noise.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1
      sync()
      // Rain comes from the existing ambient track. Other rooms have their own air and mains hum.
      if (room === 1) {
        tone(100, 0.023, 0, 0, bed)
        tone(201, 0.019, 0, 0, bed)
        rustle(540, 0.056, 0, 0, bed)
      }
      if (room === 2) {
        rustle(390, 0.179, 0, 0, bed)
        tone(129, 0.016, 0, 0, bed)
      }
      if (room === 3) {
        tone(100, 0.044, 0, 0, bed)
        tone(150, 0.025, 0, 0, bed)
        tone(300, 0.014, 0, 0, bed)
        rustle(680, 0.071, 0, 0, bed)
      }
      if (room === 0) void startClock(ctx).catch(() => undefined)
      if (room === 2) {
        intro = window.setTimeout(atmosphere, 1200 + Math.random() * 600)
        tick = window.setInterval(atmosphere, 8600)
      }
      document.addEventListener('visibilitychange', sync)
      window.addEventListener('pointerdown', resume)
      window.addEventListener('keydown', resume)
    } catch {
      void ctx?.close()
      ctx = undefined
    }
  })
  watch([audio.volume, audio.muted, audio.ambientEnabled], sync)
  onBeforeUnmount(() => {
    controller.abort()
    audio.setAmbientGain(1)
    window.clearTimeout(intro)
    window.clearInterval(tick)
    document.removeEventListener('visibilitychange', sync)
    window.removeEventListener('pointerdown', resume)
    window.removeEventListener('keydown', resume)
    void ctx?.close()
  })
  function play(cue: Cue) {
    if (!active() || !ctx) return
    resume()
    switch (cue) {
      case 'wood':
        tone(245, 0.14, 0.14)
        tone(391, 0.055, 0.12, 0.018)
        rustle(950, 0.12, 0.08)
        break
      case 'paper':
        rustle(1350, 0.18, 0.31)
        rustle(2700, 0.095, 0.23, 0.09)
        break
      case 'ink':
        for (const offset of [0.3, 0.9]) {
          rustle(3250, 0.062, 0.32, offset)
          rustle(2200, 0.08, 0.23, offset + 0.17)
        }
        break
      case 'key':
        tone(910, 0.047, 0.075)
        rustle(2200, 0.075, 0.05)
        break
      case 'stamp':
        tone(112, 0.29, 0.16)
        tone(177, 0.095, 0.09)
        rustle(780, 0.52, 0.115)
        rustle(2400, 0.12, 0.09, 0.065)
        break
    }
  }
  provide(soundKey, (cue) => {
    // A missing audio device should never interrupt an investigation.
    try {
      play(cue)
    } catch {
      /* continue silently */
    }
  })
}
