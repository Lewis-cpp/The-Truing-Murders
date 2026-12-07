// Shared logic of the two inspection overlays: generic survey steps, then one real
// investigation request; the findings shown are the evidence the backend returned.
import { computed, nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import type { EvidenceView } from '../api/types'
import { useGameStore } from '../stores/game'
import { useStageStore } from '../stores/stage'
import { propFor, type PropKind } from '../world3d/floorplan'
import { playCue } from '../world3d/spatialAudio'

export function useInspection(kind: PropKind, el: Ref<HTMLElement | null>) {
  const game = useGameStore()
  const stage = useStageStore()
  const prop = computed(() => {
    const p = stage.inspect ? propFor(stage.inspect.actionId) : undefined
    return p?.kind === kind ? p : undefined
  })
  const scene = computed(() =>
    game.view?.scenes.find((s) => s.actions.some((a) => a.action_id === prop.value?.actionId)),
  )
  const action = computed(() =>
    scene.value?.actions.find((a) => a.action_id === prop.value?.actionId),
  )
  const stepsDone = ref(0)

  /** What this prop yielded: remembered ids, or (after a reload) the room's evidence. */
  const findings = computed<EvidenceView[]>(() => {
    const p = prop.value
    if (!p || !action.value?.completed) return []
    const ids = stage.actionEvidence[p.actionId]
    const all = game.view?.evidence ?? []
    return ids
      ? all.filter((e) => ids.includes(e.evidence_id))
      : all.filter((e) => e.source.id === p.sceneId)
  })

  function onKeydown(event: KeyboardEvent) {
    if (!prop.value || event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    close()
  }
  let returnTo: HTMLElement | null = null
  watch(prop, (now, before) => {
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
    const p = prop.value
    const s = scene.value
    if (!p || !s || game.busy || action.value?.completed) return
    const before = new Set((game.view?.evidence ?? []).map((e) => e.evidence_id))
    const pending = game.pending
    const endpoint = `/api/v1/sessions/${game.view?.session.session_id}/scenes/${s.scene_id}/investigations`
    if (
      pending?.path === endpoint &&
      (pending.body as { action_id?: string } | undefined)?.action_id === p.actionId
    )
      await game.retry()
    else await game.investigate(s.scene_id, p.actionId)
    // Keep keyboard focus inside the dialog once the buttons that held it are gone.
    void nextTick(() => el.value?.focus())
    const gained = (game.view?.evidence ?? [])
      .map((e) => e.evidence_id)
      .filter((id) => !before.has(id))
    stage.rememberEvidence(p.actionId, gained)
  }

  function step(i: number) {
    if (i !== stepsDone.value) return
    playCue('key')
    stepsDone.value = i + 1
    if (stepsDone.value === prop.value?.steps.length) void complete()
  }

  function close() {
    stage.inspect = null
  }

  return { game, prop, action, stepsDone, findings, step, complete, close }
}
