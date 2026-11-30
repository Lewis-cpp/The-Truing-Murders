import { ref } from 'vue'
import { audioFiles, type SfxKind } from '../assets/stageManifest'

const STORAGE_KEY = 'tm-audio-settings'

interface AudioSettings {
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

function loadSettings(): AudioSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { muted: false, volume: 0.55, ambientEnabled: true }
    const parsed = JSON.parse(raw) as Partial<AudioSettings>
    return {
      muted: Boolean(parsed.muted),
      volume:
        typeof parsed.volume === 'number' && parsed.volume >= 0 && parsed.volume <= 1
          ? parsed.volume
          : 0.55,
      ambientEnabled: parsed.ambientEnabled ?? true,
    }
  } catch {
    return { muted: false, volume: 0.55, ambientEnabled: true }
  }
}

const initial =
  typeof window !== 'undefined'
    ? loadSettings()
    : { muted: false, volume: 0.55, ambientEnabled: true }
const muted = ref(initial.muted)
const volume = ref(initial.volume)
const ambientEnabled = ref(initial.ambientEnabled)
const unlocked = ref(false)
let ambientEl: HTMLAudioElement | null = null

function saveSettings() {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        muted: muted.value,
        volume: volume.value,
        ambientEnabled: ambientEnabled.value,
      }),
    )
  } catch {
    // Ignore storage errors in restricted contexts.
  }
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
  const el = ensureAmbient()
  if (!el) return
  el.volume = Math.max(0, Math.min(1, volume.value * 0.35))
  if (unlocked.value && !muted.value && ambientEnabled.value && volume.value > 0) {
    void el.play()?.catch(() => undefined)
  } else {
    el.pause()
  }
}

function unlock() {
  if (!unlocked.value) {
    unlocked.value = true
    syncAmbient()
  }
}

function playSfx(kind: SfxKind) {
  if (!canPlayAudio() || muted.value || volume.value <= 0) return
  const el = new Audio(audioFiles[kind])
  el.volume = Math.max(0, Math.min(1, volume.value))
  void el.play()?.catch(() => undefined)
}

function setMuted(next: boolean) {
  muted.value = next
  saveSettings()
  syncAmbient()
}

function setVolume(next: number) {
  volume.value = Math.max(0, Math.min(1, next))
  saveSettings()
  syncAmbient()
}

function setAmbientEnabled(next: boolean) {
  ambientEnabled.value = next
  saveSettings()
  syncAmbient()
}

/** Shared audio controller for ambient rain and short UI/verdict sound cues. */
export function useAudio() {
  return {
    muted,
    volume,
    ambientEnabled,
    unlocked,
    unlock,
    playSfx,
    syncAmbient,
    setMuted,
    setVolume,
    setAmbientEnabled,
  }
}
