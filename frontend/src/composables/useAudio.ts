import { ref } from 'vue'
import { getAssetBytes } from '../api/client'
import { audioFiles, type SfxKind } from '../assets/stageManifest'
import { readStored, writeStored } from './storage'

const STORAGE_KEY = 'tm-audio-settings'
export const boardTracks = {
  off: '关闭',
  unsolved: '01 · 未破的案件',
  echoes: '02 · 往事回声',
  awestruck: '03 · 惊异',
}
type Track = keyof typeof boardTracks
function isTrack(key: unknown): key is Track {
  return typeof key === 'string' && Object.hasOwn(boardTracks, key)
}

interface AudioSettings {
  music: Track
  muted: boolean
  volume: number
  ambientEnabled: boolean
}

function canPlayAudio(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof Audio !== 'undefined' &&
    !/jsdom/i.test(navigator.userAgent)
  )
}

const DEFAULT_SETTINGS: AudioSettings = {
  muted: false,
  volume: 0.55,
  ambientEnabled: true,
  music: 'unsolved',
}

function loadSettings(): AudioSettings {
  const raw = readStored(STORAGE_KEY)
  if (!raw) return DEFAULT_SETTINGS
  try {
    const parsed = JSON.parse(raw) as Partial<AudioSettings>
    return {
      muted: Boolean(parsed.muted),
      music: isTrack(parsed.music) ? parsed.music : DEFAULT_SETTINGS.music,
      volume:
        typeof parsed.volume === 'number' && parsed.volume >= 0 && parsed.volume <= 1
          ? parsed.volume
          : DEFAULT_SETTINGS.volume,
      ambientEnabled: parsed.ambientEnabled ?? DEFAULT_SETTINGS.ambientEnabled,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

const initial = loadSettings()
const music = ref(initial.music)
let caseMix = false
let player: HTMLAudioElement | undefined
function syncMusic() {
  if (
    !canPlayAudio() ||
    !caseMix ||
    music.value === 'off' ||
    !unlocked.value ||
    muted.value ||
    !volume.value
  ) {
    player?.pause()
    return
  }
  player ??= new Audio(`${import.meta.env.BASE_URL}audio/${music.value}.ogg`)
  player.loop = true
  player.volume = volume.value * 0.32
  if (player.paused) void player.play().catch(() => undefined)
}
function setCaseMix(active: boolean) {
  caseMix = active
  balanceWeather()
  syncMusic()
}
function setMusic(track: string) {
  if (!isTrack(track) || music.value === track) return
  player?.pause()
  player = undefined
  music.value = track
  saveSettings()
  syncMusic()
}
const muted = ref(initial.muted)
const volume = ref(initial.volume)
const ambientEnabled = ref(initial.ambientEnabled)
const unlocked = ref(false)
const rainLevel = 0.21
export const interactionGain = 1.5
let thunder: HTMLAudioElement | null = null
let stormTimer: number | undefined
let foreground: HTMLAudioElement | undefined
const hoverGain = 0.7
const shortGains = {
  delivery: 0.24,
  hover: hoverGain,
  interviewStart: hoverGain,
  pickerHover: hoverGain * 0.7,
}
const shortSounds = new Map<keyof typeof shortGains, HTMLAudioElement>()
let duck = 1
let recovery: number | undefined
function balanceWeather() {
  const rainMix = caseMix ? rainLevel * 0.7 : rainLevel
  if (ambientEl) ambientEl.volume = Math.min(1, duck * volume.value * rainMix * ambientGain)
  if (thunder) thunder.volume = Math.min(1, duck * volume.value * (0.56 + 0.64 * ambientGain))
}
function scheduleThunder(first: boolean) {
  if (stormTimer !== undefined) return
  const delay = first ? 6 + Math.random() * 5 : 32 + Math.random() * 38
  stormTimer = window.setTimeout(() => {
    stormTimer = undefined
    if (!document.hidden) {
      thunder ??= new Audio(audioFiles.thunder)
      balanceWeather()
      thunder.preservesPitch = false
      thunder.playbackRate = 0.88 + Math.random() * 0.24
      thunder.currentTime = 0
      void thunder.play()?.catch(() => undefined)
    }
    scheduleThunder(false)
  }, delay * 1000)
}
let ambientGain = 1
let ambientEl: HTMLAudioElement | null = null

function saveSettings() {
  writeStored(
    STORAGE_KEY,
    JSON.stringify({
      muted: muted.value,
      music: music.value,
      volume: volume.value,
      ambientEnabled: ambientEnabled.value,
    }),
  )
}

function ensureAmbient(): HTMLAudioElement | null {
  if (!canPlayAudio()) return null
  if (!ambientEl) {
    ambientEl = new Audio(audioFiles.rain)
    ambientEl.loop = true
    ambientEl.preload = 'none'
  }
  return ambientEl
}

function syncAmbient() {
  syncMusic()
  const el = ensureAmbient()
  if (!el) return
  balanceWeather()
  if (unlocked.value && !muted.value && ambientEnabled.value && volume.value > 0) {
    scheduleThunder(true)
    void el.play()?.catch(() => undefined)
  } else {
    window.clearTimeout(stormTimer)
    stormTimer = undefined
    thunder?.pause()
    el.pause()
  }
}

function unlock(playAmbient = true) {
  if (!unlocked.value) {
    unlocked.value = true
    if (playAmbient) syncAmbient()
  }
}

function stopCue() {
  for (const sound of shortSounds.values()) sound.pause()
  foreground?.pause()
  foreground = undefined
  if (recovery !== undefined) {
    window.clearInterval(recovery)
    recovery = undefined
  }
  duck = 1
  balanceWeather()
}
function duckWeather() {
  duck = 0.2
  balanceWeather()
  const start = performance.now()
  recovery = window.setInterval(() => {
    const progress = Math.min(1, Math.max(0, (performance.now() - start - 500) / 900))
    duck = 0.2 + 0.8 * progress
    balanceWeather()
    if (progress >= 1) {
      window.clearInterval(recovery)
      recovery = undefined
    }
  }, 40)
}
function playSfx(kind: SfxKind) {
  if (!canPlayAudio() || muted.value || volume.value <= 0) return
  if (
    kind === 'delivery' ||
    kind === 'hover' ||
    kind === 'pickerHover' ||
    kind === 'interviewStart'
  ) {
    let sound = shortSounds.get(kind)
    if (!sound) {
      sound = new Audio(audioFiles[kind])
      shortSounds.set(kind, sound)
    }
    sound.volume = volume.value * shortGains[kind]
    sound.currentTime = 0
    void sound.play().catch(() => {})
    return
  }
  stopCue()
  const el = new Audio(audioFiles[kind])
  foreground = el
  el.volume = Math.min(1, volume.value * interactionGain)
  if (kind === 'challenge')
    el.onplaying = () => {
      if (foreground === el && recovery === undefined) duckWeather()
    }
  void el.play()?.catch(() => {
    if (foreground === el) stopCue()
  })
}

export async function loadRecording(context: AudioContext, url: string, signal: AbortSignal) {
  const bytes = await getAssetBytes(url, signal)
  return bytes ? context.decodeAudioData(bytes) : null
}

function setMuted(next: boolean) {
  if (next) stopCue()
  muted.value = next
  saveSettings()
  syncAmbient()
}

function setVolume(next: number) {
  volume.value = Math.max(0, Math.min(1, next))
  if (foreground) foreground.volume = Math.min(1, volume.value * interactionGain)
  for (const [kind, sound] of shortSounds) sound.volume = volume.value * shortGains[kind]
  saveSettings()
  syncAmbient()
}

function setAmbientGain(next: number) {
  ambientGain = Math.max(0, Math.min(1.6, next))
  balanceWeather()
}

function setAmbientEnabled(next: boolean) {
  ambientEnabled.value = next
  saveSettings()
  syncAmbient()
}

/** Shared audio controller for ambient rain and short UI/verdict sound cues. */
export function useAudio() {
  return {
    music,
    setMusic,
    setCaseMix,
    muted,
    volume,
    ambientEnabled,
    unlocked,
    unlock,
    playSfx,
    stopCue,
    syncAmbient,
    setMuted,
    setVolume,
    setAmbientEnabled,
    setAmbientGain,
  }
}
