import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useGameStore } from './game'

export type DossierTab = 'evidence' | 'suspects' | 'board'
export type StageMode = 'lobby' | 'scene' | 'interrogation' | 'accusation' | 'review'

function seenKey(sessionId: string): string {
  return `tm-prologue-seen:${sessionId}`
}

function isPrologueSeen(sessionId: string): boolean {
  try {
    return window.localStorage.getItem(seenKey(sessionId)) === '1'
  } catch {
    return false
  }
}

function markPrologueSeen(sessionId: string) {
  try {
    window.localStorage.setItem(seenKey(sessionId), '1')
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

/** Presentation state only: which room is on stage, which dossier tab is open, and
 *  modal/prologue visibility. Server state stays in the game store. */
export const useStageStore = defineStore('stage', () => {
  const game = useGameStore()
  const chosenSceneId = ref<string | null>(null)
  const dossier = ref<DossierTab | null>(null)
  const prologueSessionId = ref<string | null>(null)
  const settingsOpen = ref(false)

  const mode = computed<StageMode>(() => {
    const view = game.view
    if (!view) return 'lobby'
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

  function showScene(id: string) {
    chosenSceneId.value = id
  }

  function toggleDossier(tab: DossierTab) {
    dossier.value = dossier.value === tab ? null : tab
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
    prologueOpen,
    settingsOpen,
    showScene,
    toggleDossier,
    openPrologueIfUnseen,
    dismissPrologue,
    replayPrologue,
  }
})
