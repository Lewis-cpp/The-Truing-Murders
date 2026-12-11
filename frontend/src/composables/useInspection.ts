// Shared logic of the inspection overlay: generic survey steps, then one real
// investigation request; the findings shown are the evidence the backend returned.
import { computed, nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import type { EvidenceView } from '../api/types'
import { inspectionSpecFor } from '../assets/inspectionSpecs'
import { useGameStore } from '../stores/game'
import { useStageStore } from '../stores/stage'
import { playCue } from '../world3d/spatialAudio'

export function useInspection(el: Ref<HTMLElement | null>) {
  const game = useGameStore()
  const stage = useStageStore()
  const spec = computed(() =>
    stage.inspect
      ? inspectionSpecFor(game.view?.session.case_id, stage.inspect.actionId)
      : undefined,
  )
  const scene = computed(() =>
    stage.inspect
      ? game.view?.scenes.find((s) =>
          s.actions.some((a) => a.action_id === stage.inspect?.actionId),
        )
      : undefined,
  )
  const action = computed(() =>
    scene.value?.actions.find((a) => a.action_id === stage.inspect?.actionId),
  )
  const stepsDone = ref(0)

  /** What this prop yielded: remembered ids only. After a reload without the
   *  per-action record we say the entry is archived instead of guessing room evidence. */
  const findings = computed<EvidenceView[]>(() => {
    const current = stage.inspect
    if (!current || !action.value?.completed) return []
    const ids = stage.actionEvidence[current.actionId]
    if (!ids?.length) return []
    const all = game.view?.evidence ?? []
    return all.filter((e) => ids.includes(e.evidence_id))
  })

  const recordArchived = computed(() => {
    const current = stage.inspect
    return Boolean(
      current && action.value?.completed && !stage.actionEvidence[current.actionId]?.length,
    )
  })

  function onKeydown(event: KeyboardEvent) {
    if (!spec.value || event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    close()
  }
  let returnTo: HTMLElement | null = null
  watch(spec, (now, before) => {
    stepsDone.value = 0
    if (now && !before) {
      returnTo = document.activeElement as HTMLElement | null
      window.addEventListener('keydown', onKeydown)
      void nextTick(() => el.value?.focus())
    } else if (!now && before) {
      window.removeEventListener('keydown', onKeydown)
      if (returnTo?.isConnected) returnTo.focus()
    }
  })
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

  async function complete() {
    const current = stage.inspect
    const s = scene.value
    if (!current || !s || game.busy || action.value?.completed) return
    const actionId = current.actionId
    const before = new Set((game.view?.evidence ?? []).map((e) => e.evidence_id))
    const pending = game.pending
    const endpoint = `/api/v1/sessions/${game.view?.session.session_id}/scenes/${s.scene_id}/investigations`
    if (
      pending?.path === endpoint &&
      (pending.body as { action_id?: string } | undefined)?.action_id === actionId
    )
      await game.retry()
    else await game.investigate(s.scene_id, actionId)
    // Keep keyboard focus inside the dialog once the buttons that held it are gone.
    void nextTick(() => el.value?.focus())
    const gained = (game.view?.evidence ?? [])
      .map((e) => e.evidence_id)
      .filter((id) => !before.has(id))
    stage.rememberEvidence(actionId, gained)
  }

  function step(i: number) {
    if (i !== stepsDone.value) return
    playCue('key')
    stepsDone.value = i + 1
    if (stepsDone.value === spec.value?.steps.length) void complete()
  }

  function close() {
    stage.inspect = null
  }

  return { game, spec, action, stepsDone, findings, recordArchived, step, complete, close }
}
