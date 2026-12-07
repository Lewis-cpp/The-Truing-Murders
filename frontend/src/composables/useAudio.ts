import { ref } from 'vue'
import { getAssetBytes } from '../api/client'
import { audioFiles, type SfxKind } from '../assets/stageManifest'
import { readStored, writeStored } from './storage'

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

const DEFAULT_SETTINGS: AudioSettings = { muted: false, volume: 0.55, ambientEnabled: true }

function loadSettings(): AudioSettings {
  const raw = readStored(STORAGE_KEY)
  if (!raw) return DEFAULT_SETTINGS
  try {
    const parsed = JSON.parse(raw) as Partial<AudioSettings>
    return {
      muted: Boolean(parsed.muted),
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
const muted = ref(initial.muted)
const volume = ref(initial.volume)
const ambientEnabled = ref(initial.ambientEnabled)
const unlocked = ref(false)
// The 3D floor scales the rain by how close the player stands to a window.
let ambientGain = 1
let ambientEl: HTMLAudioElement | null = null

function saveSettings() {
  writeStored(
    STORAGE_KEY,
    JSON.stringify({
      muted: muted.value,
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
  const el = ensureAmbient()
  if (!el) return
  el.volume = Math.max(0, Math.min(1, volume.value * 0.35 * ambientGain))
  if (unlocked.value && !muted.value && ambientEnabled.value && volume.value > 0) {
    void el.play()?.catch(() => undefined)
  } else {
    el.pause()
  }
}

function unlock(playAmbient = true) {
  if (!unlocked.value) {
    unlocked.value = true
    if (playAmbient) syncAmbient()
  }
}

function playSfx(kind: SfxKind) {
  if (!canPlayAudio() || muted.value || volume.value <= 0) return
  const el = new Audio(audioFiles[kind])
  el.volume = Math.max(0, Math.min(1, volume.value))
  void el.play()?.catch(() => undefined)
}

export async function loadRecording(context: AudioContext, url: string, signal: AbortSignal) {
  const bytes = await getAssetBytes(url, signal)
  return bytes ? context.decodeAudioData(bytes) : null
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

function setAmbientGain(next: number) {
  ambientGain = Math.max(0, Math.min(1.6, next))
  if (ambientEl) ambientEl.volume = Math.max(0, Math.min(1, volume.value * 0.35 * ambientGain))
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
    setAmbientGain,
  }
}
