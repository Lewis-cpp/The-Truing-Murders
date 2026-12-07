import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { readStored, writeStored } from '../composables/storage'
import { REGION_LABELS, WORLD_CASE_ID, type RegionId } from '../world3d/floorplan'
import type { Quality } from '../world3d/postProcess'
import { useGameStore } from './game'

export type DossierTab = 'evidence' | 'suspects' | 'board'
export type StageMode = 'lobby' | 'scene' | 'interrogation' | 'accusation' | 'review'
export type ViewMode = 'board' | 'world3d'
export type WebglFallbackReason = 'lost' | 'failed'
export interface InterviewQuote {
  id: string
  speaker: string
  text: string
}

const EXPLORE_KEY = 'tm-explore-settings'

function seenKey(sessionId: string): string {
  return `tm-prologue-seen:${sessionId}`
}

function evidenceKey(sessionId: string): string {
  return `tm-action-evidence:${sessionId}`
}

function quoteKey(sessionId: string): string {
  return `tm-interview-quotes:${sessionId}`
}

function loadQuotes(sessionId: string): InterviewQuote[] {
  try {
    const stored: unknown = JSON.parse(readStored(quoteKey(sessionId)) ?? '[]')
    return Array.isArray(stored)
      ? stored.filter(
          (quote): quote is InterviewQuote =>
            quote &&
            typeof quote.id === 'string' &&
            typeof quote.speaker === 'string' &&
            typeof quote.text === 'string',
        )
      : []
  } catch {
    return []
  }
}

function isPrologueSeen(sessionId: string): boolean {
  return readStored(seenKey(sessionId)) === '1'
}

function markPrologueSeen(sessionId: string) {
  writeStored(seenKey(sessionId), '1')
}

interface ExploreSettings {
  quality: Quality
  sensitivity: number
  flashlight: boolean
}

function loadExplore(): ExploreSettings {
  const fallback: ExploreSettings = { quality: 'cinematic', sensitivity: 1, flashlight: true }
  try {
    const parsed = JSON.parse(readStored(EXPLORE_KEY) ?? '{}') as Partial<ExploreSettings>
    return {
      quality: parsed.quality === 'performance' ? 'performance' : 'cinematic',
      sensitivity:
        typeof parsed.sensitivity === 'number' &&
        parsed.sensitivity >= 0.2 &&
        parsed.sensitivity <= 3
          ? parsed.sensitivity
          : 1,
      flashlight: parsed.flashlight ?? true,
    }
  } catch {
    return fallback
  }
}

function loadActionEvidence(sessionId: string): Record<string, string[]> {
  try {
    return JSON.parse(readStored(evidenceKey(sessionId)) ?? '{}') as Record<string, string[]>
  } catch {
    return {}
  }
}

/** Presentation state only: the room in the survey list, the 3D exploration state (where
 *  the player stands, what they aim at, which overlay is open, torch and picture settings)
 *  and modal/prologue visibility. Server state stays in the game store. */
export const useStageStore = defineStore('stage', () => {
  const game = useGameStore()
  const chosenSceneId = ref<string | null>(null)
  const dossier = ref<DossierTab | null>(null)
  const lobbyOpen = ref(false)
  const notesOpen = ref(false)
  const viewMode = ref<ViewMode>('board')
  const prologueSessionId = ref<string | null>(null)
  const settingsOpen = ref(false)
  const homeOpen = ref(true)

  // 3D exploration. `world3d` turns true only once the engine is actually rendering;
  // without WebGL the floorplan survey list is the whole stage.
  const world3d = ref(false)
  const webglFallback = ref<WebglFallbackReason | null>(null)
  const pointerLocked = ref(false)
  const floorplanOpen = ref(false)
  const roomSceneId = ref<string | null>(null)
  const region = ref<RegionId>('S01')
  const target = ref<string | null>(null)
  const openDoors = ref<string[]>([])
  // `fromWorld`: opened by using the prop in 3D (the camera pushes in); from the survey list
  // the player may be anywhere, so the view stays put.
  const inspect = ref<{ actionId: string; review: boolean; fromWorld?: boolean } | null>(null)
  const peekEvidenceId = ref<string | null>(null)
  const player = ref({ x: 0, z: 0, yaw: 0 })
  const teleportTo = ref<{ sceneId: string; n: number } | null>(null)
  const caption = ref<{ id: number; text: string } | null>(null)
  const explore = ref(loadExplore())
  const actionEvidence = ref<Record<string, string[]>>({})
  const interviewQuotes = ref<InterviewQuote[]>([])
  let captionId = 0
  const enteredRegions = new Set<string>()

  const mode = computed<StageMode>(() => {
    const view = game.view
    if (!view || homeOpen.value || lobbyOpen.value) return 'lobby'
    if (game.review) return 'review'
    if (view.session.phase === 'ACCUSATION') return 'accusation'
    if (view.session.active_npc_id) return 'interrogation'
    return 'scene'
  })

  const prologueOpen = computed(() =>
    Boolean(prologueSessionId.value && game.view?.session.session_id === prologueSessionId.value),
  )

  // A choice the current game does not offer (a restart, a stale pick) falls back to
  // the first open room.
  const sceneId = computed(() => {
    const scenes = game.view?.scenes ?? []
    return scenes.some((scene) => scene.scene_id === chosenSceneId.value)
      ? chosenSceneId.value
      : (scenes[0]?.scene_id ?? null)
  })

  const regionLabel = computed(() => {
    if (!world3d.value) {
      return (
        game.view?.scenes.find((s) => s.scene_id === sceneId.value)?.name ??
        game.view?.session.title ??
        ''
      )
    }
    return (
      game.view?.scenes.find((s) => s.scene_id === region.value)?.name ??
      REGION_LABELS[region.value]
    )
  })

  const has3dCase = computed(() => game.view?.session.case_id === WORLD_CASE_ID)

  /** Anything that needs a free cursor and stops the walk, keyed by reason. */
  const overlays = computed(() => ({
    lobby: homeOpen.value || lobbyOpen.value,
    prologue: prologueOpen.value,
    settings: settingsOpen.value,
    dossier: dossier.value !== null,
    notes: notesOpen.value,
    floorplan: floorplanOpen.value,
    room: roomSceneId.value !== null,
    inspect: inspect.value !== null,
    peek: peekEvidenceId.value !== null,
    stage: mode.value !== 'scene' && mode.value !== 'lobby',
  }))

  watch(explore, (value) => writeStored(EXPLORE_KEY, JSON.stringify(value)), { deep: true })

  // Per-game memory of which evidence each prop gave, so a revisit reopens the right card.
  // Also align viewMode with the loaded case (3D floor for case_001, murder board for 2D/lobby).
  watch(
    [() => game.view?.session.session_id, () => game.view?.session.case_id],
    ([id, caseId]) => {
      actionEvidence.value = id ? loadActionEvidence(id) : {}
      interviewQuotes.value = id ? loadQuotes(id) : []
      enteredRegions.clear()
      inspect.value = null
      peekEvidenceId.value = null
      floorplanOpen.value = false
      notesOpen.value = false
      lobbyOpen.value = false
      roomSceneId.value = null
      viewMode.value = caseId === WORLD_CASE_ID ? 'world3d' : 'board'
    },
    { immediate: true, flush: 'sync' },
  )

  function showScene(id: string) {
    chosenSceneId.value = id
  }

  /** 2D board: open a room's independent investigation window. */
  function openRoom(id: string) {
    chosenSceneId.value = id
    roomSceneId.value = id
  }

  function closeRoom() {
    roomSceneId.value = null
  }

  function toggleDossier(tab: DossierTab) {
    dossier.value = dossier.value === tab ? null : tab
  }

  function setViewMode(next: ViewMode) {
    if (next === 'world3d' && !has3dCase.value) {
      viewMode.value = 'board'
      return
    }
    viewMode.value = next
    if (next === 'board') {
      floorplanOpen.value = false
      pointerLocked.value = false
    } else {
      roomSceneId.value = null
    }
  }

  function toggleViewMode() {
    setViewMode(viewMode.value === 'world3d' ? 'board' : 'world3d')
  }

  function toggleNotes(open?: boolean) {
    notesOpen.value = typeof open === 'boolean' ? open : !notesOpen.value
  }

  function openLobby() {
    lobbyOpen.value = true
    homeOpen.value = false
    dossier.value = null
    notesOpen.value = false
    floorplanOpen.value = false
    settingsOpen.value = false
    inspect.value = null
    peekEvidenceId.value = null
    pointerLocked.value = false
  }

  function closeLobby() {
    lobbyOpen.value = false
  }

  function openHome() {
    openLobby()
    homeOpen.value = true
    lobbyOpen.value = false
  }

  function enterCase() {
    homeOpen.value = false
    closeLobby()
  }

  function say(text: string) {
    caption.value = { id: ++captionId, text }
  }

  /** The player crossed into another part of the floor; a first visit gets a line. */
  function enterRegion(next: RegionId) {
    region.value = next
    if (next === 'HALL') return
    chosenSceneId.value = next
    if (enteredRegions.has(next)) return
    enteredRegions.add(next)
    const scene = game.view?.scenes.find((s) => s.scene_id === next)
    const line = scene?.description.split(/(?<=[。！？])/)[0]
    if (line) say(line)
  }

  function requestTeleport(id: string) {
    if (game.view?.scenes.some((scene) => scene.scene_id === id)) showScene(id)
    teleportTo.value = { sceneId: id, n: (teleportTo.value?.n ?? 0) + 1 }
  }

  function rememberEvidence(actionId: string, ids: string[]) {
    const sessionId = game.view?.session.session_id
    if (!sessionId || !ids.length) return
    actionEvidence.value = { ...actionEvidence.value, [actionId]: ids }
    writeStored(evidenceKey(sessionId), JSON.stringify(actionEvidence.value))
  }

  function toggleInterviewQuote(quote: InterviewQuote) {
    const sessionId = game.view?.session.session_id
    if (!sessionId) return
    interviewQuotes.value = interviewQuotes.value.some((entry) => entry.id === quote.id)
      ? interviewQuotes.value.filter((entry) => entry.id !== quote.id)
      : [...interviewQuotes.value, quote]
    writeStored(quoteKey(sessionId), JSON.stringify(interviewQuotes.value))
  }

  function openPrologueIfUnseen(sessionId: string) {
    if (!isPrologueSeen(sessionId)) {
      prologueSessionId.value = sessionId
    }
  }

  function dismissPrologue() {
    if (prologueSessionId.value) {
      markPrologueSeen(prologueSessionId.value)
      prologueSessionId.value = null
    }
  }

  function replayPrologue() {
    const sessionId = game.view?.session.session_id ?? null
    if (sessionId) {
      prologueSessionId.value = sessionId
      settingsOpen.value = false
    }
  }

  return {
    mode,
    sceneId,
    dossier,
    homeOpen,
    lobbyOpen,
    notesOpen,
    viewMode,
    prologueOpen,
    settingsOpen,
    world3d,
    webglFallback,
    pointerLocked,
    floorplanOpen,
    roomSceneId,
    region,
    regionLabel,
    target,
    openDoors,
    inspect,
    peekEvidenceId,
    player,
    teleportTo,
    caption,
    explore,
    actionEvidence,
    interviewQuotes,
    overlays,
    showScene,
    openRoom,
    closeRoom,
    toggleDossier,
    openHome,
    enterCase,
    setViewMode,
    toggleViewMode,
    toggleNotes,
    openLobby,
    closeLobby,
    say,
    enterRegion,
    requestTeleport,
    rememberEvidence,
    toggleInterviewQuote,
    openPrologueIfUnseen,
    dismissPrologue,
    replayPrologue,
  }
})
