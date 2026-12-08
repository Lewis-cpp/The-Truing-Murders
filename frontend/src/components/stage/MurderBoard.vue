<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { NpcView, RelationshipEdge, RelationshipNode } from '../../api/types'
import { portraitFor, stateLabel } from '../../assets/stageManifest'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'
import EvidencePanel from '../evidence/EvidencePanel.vue'
import TimelineTrace from './TimelineTrace.vue'

const props = defineProps<{
  has3d: boolean
}>()

const game = useGameStore()
const stage = useStageStore()
const failedPortraits = reactive<Record<string, boolean>>({})

const relationsEl = ref<HTMLElement | null>(null)
const threads = ref<Array<{ id: string; d: string; conflict: boolean }>>([])
let threadObserver: ResizeObserver | null = null
let threadRaf = 0

function measureThreads() {
  const root = relationsEl.value
  if (!root || typeof window.matchMedia !== 'function') return
  if (window.matchMedia('(max-width: 760px)').matches) {
    threads.value = []
    return
  }
  const rootRect = root.getBoundingClientRect()
  const nodeRects = new Map<string, DOMRect>()
  for (const node of root.querySelectorAll<HTMLElement>('[data-board-node]')) {
    const id = node.dataset.boardNode
    if (id) nodeRects.set(id, node.getBoundingClientRect())
  }
  const candidates: Array<{ id: string; d: string; conflict: boolean }> = []
  for (const event of root.querySelectorAll<HTMLElement>('[data-timeline-event]')) {
    const anchor = event.querySelector<HTMLElement>('[data-thread-anchor]')
    if (!anchor) continue
    const anchorRect = anchor.getBoundingClientRect()
    const participants = (event.dataset.participants ?? '').split(',').filter(Boolean)
    const conflict = event.dataset.conflict === '1'
    for (const participant of participants) {
      const nodeRect = nodeRects.get(participant)
      if (!nodeRect) continue
      const x1 = nodeRect.left + nodeRect.width / 2 - rootRect.left
      const y1 = nodeRect.bottom - rootRect.top
      const x2 = anchorRect.left + anchorRect.width / 2 - rootRect.left
      const y2 = anchorRect.top + anchorRect.height / 2 - rootRect.top
      if (y2 <= y1) continue
      const sag = Math.max(24, (y2 - y1) * 0.32)
      candidates.push({
        id: `${event.dataset.timelineEvent}-${participant}`,
        conflict,
        d: `M${x1.toFixed(1)} ${y1.toFixed(1)} C${x1.toFixed(1)} ${(y1 + sag).toFixed(1)}, ${x2.toFixed(1)} ${(y2 - sag).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      })
    }
  }
  candidates.sort((a, b) => Number(b.conflict) - Number(a.conflict))
  threads.value = candidates.slice(0, 18)
}

function scheduleThreads() {
  if (typeof window === 'undefined') return
  if (typeof requestAnimationFrame !== 'function') {
    measureThreads()
    return
  }
  cancelAnimationFrame(threadRaf)
  threadRaf = requestAnimationFrame(measureThreads)
}

onMounted(() => {
  scheduleThreads()
  window.addEventListener('resize', scheduleThreads)
  if (typeof ResizeObserver !== 'undefined' && relationsEl.value) {
    threadObserver = new ResizeObserver(scheduleThreads)
    threadObserver.observe(relationsEl.value)
  }
})

onBeforeUnmount(() => {
  if (typeof requestAnimationFrame === 'function') cancelAnimationFrame(threadRaf)
  window.removeEventListener('resize', scheduleThreads)
  threadObserver?.disconnect()
})

watch(
  [() => game.view?.timeline, () => game.view?.relationships],
  () => void nextTick(scheduleThreads),
  { deep: true },
)

const phaseLabels: Record<string, string> = {
  INVESTIGATION: '现场调查',
  DEEP_INVESTIGATION: '深入调查',
  INTERROGATION: '审讯中',
  ACCUSATION: '指控阶段',
  REVIEW: '结案复盘',
  FINISHED: '已结案',
}

const session = computed(() => game.view?.session ?? null)
const caseId = computed(() => session.value?.case_id ?? null)
const canInterrogate = computed(
  () => session.value?.available_actions.includes('SET_INTERROGATION') ?? false,
)
const canAccuse = computed(
  () => session.value?.available_actions.includes('OPEN_ACCUSATION') ?? false,
)

const accusationNote = computed(() => {
  if (!canAccuse.value) return '当前阶段不能发起指控，请先完成现场调查。'
  const pending = actionStats.value.pendingEnabled.length
  return pending > 0
    ? `仍有 ${pending} 处现场勘查点待调查，也可以随时发起指控。`
    : '关键区域与人员均已触达，可以发起最终指控。'
})

const briefingText = computed(() => {
  const intro = game.view?.intro_text?.trim()
  if (intro) return intro
  const summary = game.cases.find((c) => c.case_id === caseId.value)?.synopsis
  return summary ?? '请查看现场勘查点与涉案人物关系，收集关键证物并还原案发真相。'
})

const actionStats = computed(() => {
  const scenes = game.view?.scenes ?? []
  const all = scenes.flatMap((scene) =>
    scene.actions.map((action) => ({
      ...action,
      sceneName: scene.name,
    })),
  )
  const completed = all.filter((a) => a.completed).length
  const pendingEnabled = all.filter((a) => a.enabled && !a.completed)
  return {
    total: all.length,
    completed,
    pendingEnabled,
    sceneCount: scenes.length,
  }
})

const timelineConflictCount = computed(() => {
  const seen = new Set<string>()
  for (const item of game.view?.timeline.items ?? []) {
    for (const conflict of item.known_conflicts) {
      const pair = [item.timeline_event_id, conflict.id].sort().join('::')
      seen.add(pair)
    }
  }
  return seen.size
})

const evidenceConflictCount = computed(() => {
  return (game.view?.evidence ?? []).filter((e) => e.known_conflicts.length > 0).length
})

const uninterviewedSuspects = computed(() => {
  return (game.view?.npcs ?? []).filter(
    (npc) =>
      npc.is_contactable &&
      npc.fixed_statement === null &&
      npc.known_statements.length === 0 &&
      npc.presented_evidence_ids.length === 0 &&
      npc.topics.every((topic) => !topic.asked),
  )
})

const nextStepHint = computed(() => {
  const view = game.view
  if (!view) return ''
  const conflicts = timelineConflictCount.value
  const contactable = view.npcs.filter((n) => n.is_contactable)
  if (conflicts > 0 && contactable.length > 0) {
    return `时间线已发现 ${conflicts} 处矛盾，点击嫌疑人拍立得进入 AI 审讯，或打开关系与时间线核对。`
  }
  if (evidenceConflictCount.value > 0 && contactable.length > 0) {
    return `已有 ${evidenceConflictCount.value} 项物证存在疑点冲突，可向相关嫌疑人出示证物追问。`
  }
  if (actionStats.value.pendingEnabled.length > 0) {
    const first = actionStats.value.pendingEnabled[0]
    return `当前还有 ${actionStats.value.pendingEnabled.length} 处现场勘查点待调查（建议优先查看「${first.sceneName}」）。`
  }
  if (uninterviewedSuspects.value.length > 0) {
    return `现场线索已初步汇集，还有 ${uninterviewedSuspects.value.length} 位嫌疑人尚未深挖口供，点击拍立得开始 AI 审讯。`
  }
  if (
    view.session.phase === 'DEEP_INVESTIGATION' ||
    view.session.available_actions.includes('OPEN_ACCUSATION')
  ) {
    return '关键区域与人员均已触达，可复核证物与证词、关系与时间线，准备就绪后发起指控。'
  }
  return '浏览案情关系板与现场勘查记录，点击嫌疑人拍立得展开调查。'
})

interface BoardNode {
  id: string
  name: string
  role: string
  publicIdentity: string
  isVictim: boolean
  npc: NpcView | null
  x: number
  y: number
  rot: number
}

function isVictimNode(node: RelationshipNode, npcIds: Set<string>): boolean {
  if (node.character_id === 'VICTIM') return true
  if (/死者|被害/.test(node.role) || /死者|被害/.test(node.public_identity)) return true
  return !npcIds.has(node.character_id)
}

function suspectSlots(
  count: number,
  hasVictim: boolean,
): Array<{ x: number; y: number; rot: number }> {
  if (!hasVictim) {
    if (count === 1) return [{ x: 50, y: 50, rot: -1.2 }]
    if (count === 2) {
      return [
        { x: 28, y: 50, rot: -2 },
        { x: 72, y: 50, rot: 2 },
      ]
    }
    if (count === 3) {
      return [
        { x: 20, y: 50, rot: -2 },
        { x: 50, y: 46, rot: 0.8 },
        { x: 80, y: 50, rot: 2 },
      ]
    }
    if (count === 4) {
      return [
        { x: 18, y: 25, rot: -2.2 },
        { x: 82, y: 25, rot: 2.2 },
        { x: 22, y: 76, rot: 1.5 },
        { x: 78, y: 76, rot: -1.5 },
      ]
    }
  }
  if (count === 1) return [{ x: 20, y: 50, rot: -2 }]
  if (count === 2) {
    return [
      { x: 18, y: 50, rot: -2.2 },
      { x: 82, y: 50, rot: 2.2 },
    ]
  }
  if (count === 3) {
    return [
      { x: 18, y: 25, rot: -2.2 },
      { x: 18, y: 76, rot: 1.8 },
      { x: 82, y: 50, rot: 2 },
    ]
  }
  if (count === 4) {
    return [
      { x: 17, y: 25, rot: -2.4 },
      { x: 83, y: 25, rot: 2.2 },
      { x: 20, y: 76, rot: 1.8 },
      { x: 80, y: 76, rot: -1.8 },
    ]
  }
  return Array.from({ length: count }, (_, idx) => {
    const angle = (Math.PI * 2 * idx) / count - Math.PI * 0.75
    return {
      x: Math.round((50 + Math.cos(angle) * 34) * 10) / 10,
      y: Math.round((50 + Math.sin(angle) * 28) * 10) / 10,
      rot: idx % 2 === 0 ? -1.8 : 1.8,
    }
  })
}

const boardNodes = computed<BoardNode[]>(() => {
  const view = game.view
  if (!view) return []
  const npcMap = new Map<string, NpcView>(view.npcs.map((n) => [n.npc_id, n]))
  const npcIds = new Set(npcMap.keys())
  const relNodes = view.relationships.nodes ?? []

  const victimRel = relNodes.find((n) => isVictimNode(n, npcIds)) ?? null
  const seen = new Set<string>()
  const suspects: Array<{
    id: string
    name: string
    role: string
    publicIdentity: string
    npc: NpcView | null
  }> = []

  if (victimRel) seen.add(victimRel.character_id)

  for (const relNode of relNodes) {
    if (seen.has(relNode.character_id)) continue
    seen.add(relNode.character_id)
    const npc = npcMap.get(relNode.character_id) ?? null
    suspects.push({
      id: relNode.character_id,
      name: npc?.name ?? relNode.name,
      role: relNode.role,
      publicIdentity: npc?.public_identity ?? relNode.public_identity,
      npc,
    })
  }

  for (const npc of view.npcs) {
    if (seen.has(npc.npc_id)) continue
    seen.add(npc.npc_id)
    suspects.push({
      id: npc.npc_id,
      name: npc.name,
      role: npc.public_identity,
      publicIdentity: npc.public_identity,
      npc,
    })
  }

  const hasVictim = victimRel !== null
  const slots = suspectSlots(suspects.length, hasVictim)
  const nodes: BoardNode[] = []

  if (victimRel) {
    nodes.push({
      id: victimRel.character_id,
      name: victimRel.name,
      role: victimRel.role,
      publicIdentity: victimRel.public_identity,
      isVictim: true,
      npc: null,
      x: 50,
      y: 50,
      rot: -0.6,
    })
  }

  suspects.forEach((item, index) => {
    const slot = slots[index] ?? { x: 50, y: 50, rot: 0 }
    nodes.push({
      ...item,
      isVictim: false,
      x: slot.x,
      y: slot.y,
      rot: slot.rot,
    })
  })

  return nodes
})

const nodeById = computed(() => new Map(boardNodes.value.map((n) => [n.id, n])))

interface BoardEdgeLayout {
  edge: RelationshipEdge
  fromName: string
  toName: string
  pathD: string
  labelX: number
  labelY: number
  tone: 'fact' | 'testimony' | 'conflict'
}

const SVG_W = 1000
const SVG_H = 600

const boardEdges = computed<BoardEdgeLayout[]>(() => {
  const edges = game.view?.relationships.edges ?? []
  const map = nodeById.value
  const pairTotals = new Map<string, number>()
  const pairSeen = new Map<string, number>()

  const valid = edges.filter((e) => map.has(e.from_character_id) && map.has(e.to_character_id))

  for (const edge of valid) {
    const key = [edge.from_character_id, edge.to_character_id].sort().join('::')
    pairTotals.set(key, (pairTotals.get(key) ?? 0) + 1)
  }

  return valid.map((edge) => {
    const from = map.get(edge.from_character_id)!
    const to = map.get(edge.to_character_id)!
    const key = [edge.from_character_id, edge.to_character_id].sort().join('::')
    const total = pairTotals.get(key) ?? 1
    const idx = pairSeen.get(key) ?? 0
    pairSeen.set(key, idx + 1)

    const x1 = (from.x / 100) * SVG_W
    const y1 = (from.y / 100) * SVG_H
    const x2 = (to.x / 100) * SVG_W
    const y2 = (to.y / 100) * SVG_H
    const dx = x2 - x1
    const dy = y2 - y1
    const len = Math.hypot(dx, dy) || 1
    const nx = -dy / len
    const ny = dx / len

    const spread = total > 1 ? (idx - (total - 1) / 2) * 56 : 0
    const cx = (x1 + x2) / 2 + nx * spread
    const cy = (y1 + y2) / 2 + ny * spread

    // Midpoint of quadratic bezier at t = 0.5
    const mx = 0.25 * x1 + 0.5 * cx + 0.25 * x2
    const my = 0.25 * y1 + 0.5 * cy + 0.25 * y2

    const tone: BoardEdgeLayout['tone'] =
      edge.known_conflicts.length > 0
        ? 'conflict'
        : edge.assertion_kind === 'TESTIMONY'
          ? 'testimony'
          : 'fact'

    return {
      edge,
      fromName: from.name,
      toName: to.name,
      pathD: `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      labelX: (mx / SVG_W) * 100,
      labelY: (my / SVG_H) * 100,
      tone,
    }
  })
})

function portraitUrl(node: BoardNode): string | null {
  const cid = caseId.value
  if (!cid || failedPortraits[`${cid}:${node.id}`]) return null
  return portraitFor(cid, node.id, node.npc?.display_state ?? 'CALM')
}

function markPortraitError(nodeId: string) {
  if (caseId.value) failedPortraits[`${caseId.value}:${nodeId}`] = true
}

function stateTone(displayState: string): 'calm' | 'tense' | 'shaken' {
  if (
    displayState === 'PRESSURED' ||
    displayState === 'PARTIAL_CONFESSION' ||
    displayState === 'CONFESSION'
  ) {
    return 'shaken'
  }
  if (displayState === 'DEFENSIVE' || displayState === 'NERVOUS' || displayState === 'EVADING') {
    return 'tense'
  }
  return 'calm'
}

function talkTestId(npcId: string): string {
  // Yield talk-{npcId} to SuspectRoster when the suspects tab in DossierDrawer is open
  // so Playwright strict-mode queries always resolve to one unique visible control.
  return stage.dossier === 'suspects' ? `board-talk-${npcId}` : `talk-${npcId}`
}

function enterWorld3d() {
  stage.setViewMode('world3d')
}
</script>

<template>
  <section
    v-if="game.view && session"
    class="murder-board tm-cork-surface"
    data-testid="murder-board"
    aria-label="暗黑软木案情板"
  >
    <header class="board-topbar">
      <div class="board-identity">
        <button
          type="button"
          class="lobby-return-btn"
          data-testid="open-lobby"
          @click="stage.openLobby()"
        >
          <svg
            class="btn-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
          <span>卷宗大厅</span>
        </button>
        <h1 class="board-title">{{ session.title }}</h1>
        <span class="board-phase-tag">{{ phaseLabels[session.phase] ?? session.phase }}</span>
      </div>

      <div class="board-metrics" role="group" aria-label="本案调查进度">
        <span class="metric-pill">
          本案搜证进度：<strong>{{ actionStats.completed }} / {{ actionStats.total }}</strong>
        </span>
        <span class="metric-pill">
          已解锁区域：<strong>{{ actionStats.sceneCount }}</strong>
        </span>
        <span class="metric-pill">
          已获证物：<strong>{{ game.view.evidence.length }}</strong>
        </span>
      </div>

      <button
        v-if="props.has3d"
        type="button"
        class="enter-3d-btn"
        data-testid="enter-world3d"
        @click="enterWorld3d"
      >
        <svg
          class="btn-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"
          />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
        <span>进入 3D 现场勘查</span>
      </button>
    </header>

    <!-- Red-pushpin parchment case briefing + taped next-step guide -->
    <div class="briefing-stack">
      <article class="briefing-card tm-parchment-card" data-testid="case-briefing">
        <span class="board-pushpin tm-pushpin" aria-hidden="true" />
        <div class="briefing-inner tm-double-frame">
          <h2 class="briefing-heading">案情简报 · {{ session.title }}</h2>
          <p class="briefing-body">{{ briefingText }}</p>
          <div class="briefing-divider" aria-hidden="true" />
          <button
            type="button"
            class="prologue-replay-btn"
            data-testid="board-replay-prologue"
            @click="stage.replayPrologue()"
          >
            <span>回看案情序章</span>
            <svg
              class="btn-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <rect width="18" height="18" x="3" y="3" rx="2" />
              <path d="m10 8 6 4-6 4Z" />
            </svg>
          </button>
        </div>
      </article>

      <div class="next-step-tape tm-tape-label" data-testid="next-step-hint" role="note">
        <svg
          class="btn-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <span><strong>下一步提示：</strong>{{ nextStepHint }}</span>
      </div>
    </div>

    <!-- Integrated Scene / Location Investigation Panel -->
    <section
      class="scenes-section"
      data-testid="board-scenes"
      aria-labelledby="board-scenes-heading"
    >
      <div class="section-bar">
        <h2 id="board-scenes-heading" class="section-heading">现场勘查点</h2>
        <p class="section-note">
          已完成 {{ actionStats.completed }}/{{ actionStats.total }} 项调查 · 切换房间直接勘查
        </p>
      </div>
      <div class="scenes-host">
        <slot name="scenes" />
      </div>
    </section>

    <!-- Evidence library: the dock's evidence tool, inline in the scroll flow. -->
    <section
      class="board-section"
      data-testid="board-evidence"
      aria-labelledby="board-evidence-heading"
    >
      <div class="section-bar">
        <h2 id="board-evidence-heading" class="section-heading">证据卷宗</h2>
        <p class="section-note">
          已获证物 {{ game.view?.evidence.length ?? 0 }} 件 · 点击查看详情与证词
        </p>
      </div>
      <EvidencePanel board />
    </section>

    <!-- Center Polaroid Relationship Board -->
    <section
      ref="relationsEl"
      class="relationship-section"
      data-testid="polaroid-board"
      aria-labelledby="board-relations-heading"
    >
      <svg v-if="threads.length" class="case-threads" aria-hidden="true">
        <path
          v-for="thread in threads"
          :key="thread.id"
          :d="thread.d"
          :class="{ 'is-conflict': thread.conflict }"
        />
      </svg>

      <div class="section-bar">
        <h2 id="board-relations-heading" class="section-heading">人物关系与时间线</h2>
        <p class="section-note">点击嫌疑人拍立得进入 AI 审讯 · 时间线在下方</p>
      </div>

      <div v-if="boardNodes.length" class="polaroid-stage">
        <svg
          class="string-layer"
          :viewBox="`0 0 ${SVG_W} ${SVG_H}`"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <path
            v-for="item in boardEdges"
            :key="item.edge.relationship_id"
            :d="item.pathD"
            class="relation-string"
            :data-tone="item.tone"
          />
        </svg>

        <div
          v-for="item in boardEdges"
          :key="`label-${item.edge.relationship_id}`"
          class="edge-pill"
          :data-testid="`board-edge-${item.edge.relationship_id}`"
          :data-tone="item.tone"
          :title="item.edge.description"
          :style="{ left: `${item.labelX}%`, top: `${item.labelY}%` }"
        >
          {{ item.edge.relationship_type }}
        </div>

        <template v-for="node in boardNodes" :key="node.id">
          <!-- Contactable suspect polaroid: interactive button -->
          <button
            v-if="!node.isVictim && node.npc && node.npc.is_contactable"
            type="button"
            class="polaroid-card is-suspect is-interactive"
            :data-testid="talkTestId(node.id)"
            :data-board-node="node.id"
            :disabled="!canInterrogate || game.busy"
            :style="{
              left: `${node.x}%`,
              top: `${node.y}%`,
              '--card-rot': `${node.rot}deg`,
            }"
            @click="game.talk(node.id)"
          >
            <span class="card-pin tm-pushpin" aria-hidden="true" />
            <span class="role-tape is-suspect-tape">嫌疑人</span>
            <span class="photo-frame">
              <img
                v-if="portraitUrl(node)"
                :src="portraitUrl(node)!"
                alt=""
                decoding="async"
                @error="markPortraitError(node.id)"
              />
              <span v-else class="silhouette-wrap" aria-hidden="true">
                <svg class="silhouette-svg" viewBox="0 0 80 88" fill="none">
                  <circle cx="40" cy="29" r="15" fill="currentColor" opacity="0.32" />
                  <path
                    d="M14 82c2-18 12-28 26-28s24 10 26 28"
                    fill="currentColor"
                    opacity="0.28"
                  />
                </svg>
                <span class="silhouette-initial">{{ node.name.slice(0, 1) }}</span>
              </span>
            </span>
            <span class="card-caption">
              <strong class="card-name">{{ node.name }}</strong>
              <span class="card-role">{{ node.publicIdentity }}</span>
            </span>
            <span class="card-footer">
              <span class="state-chip" :data-tone="stateTone(node.npc.display_state)">
                {{ stateLabel(node.npc.display_state) }}
              </span>
              <span v-if="canInterrogate" class="talk-cue">AI 审讯</span>
            </span>
          </button>

          <!-- Victim or non-contactable character polaroid -->
          <article
            v-else
            class="polaroid-card"
            :class="node.isVictim ? 'is-victim' : 'is-suspect is-locked'"
            :data-testid="`board-node-${node.id}`"
            :data-board-node="node.id"
            :style="{
              left: `${node.x}%`,
              top: `${node.y}%`,
              '--card-rot': `${node.rot}deg`,
            }"
          >
            <span class="card-pin tm-pushpin" aria-hidden="true" />
            <span class="role-tape" :class="node.isVictim ? 'is-victim-tape' : 'is-suspect-tape'">
              {{ node.isVictim ? '死者' : '涉案人' }}
            </span>
            <div class="photo-frame">
              <img
                v-if="portraitUrl(node)"
                :src="portraitUrl(node)!"
                alt=""
                decoding="async"
                @error="markPortraitError(node.id)"
              />
              <div v-else class="silhouette-wrap" aria-hidden="true">
                <svg class="silhouette-svg" viewBox="0 0 80 88" fill="none">
                  <circle cx="40" cy="29" r="15" fill="currentColor" opacity="0.32" />
                  <path
                    d="M14 82c2-18 12-28 26-28s24 10 26 28"
                    fill="currentColor"
                    opacity="0.28"
                  />
                </svg>
                <span class="silhouette-initial">{{ node.name.slice(0, 1) }}</span>
              </div>
            </div>
            <div class="card-caption">
              <strong class="card-name">{{ node.name }}</strong>
              <span class="card-role">{{ node.publicIdentity }}</span>
            </div>
            <div class="card-footer">
              <span v-if="node.isVictim" class="victim-badge">{{ node.role }}</span>
              <span v-else-if="node.npc" class="state-chip" data-tone="calm">
                {{ stateLabel(node.npc.display_state) }} · 暂不可交谈
              </span>
            </div>
          </article>
        </template>
      </div>

      <p v-else class="board-empty">暂未记录涉案人物，展开现场勘查后关系网络将在此呈现。</p>

      <!-- Narrow-screen readable relationship ledger -->
      <ul v-if="boardEdges.length" class="mobile-edge-list" aria-label="人物关系摘要">
        <li
          v-for="item in boardEdges"
          :key="`mobile-${item.edge.relationship_id}`"
          class="mobile-edge-item"
          :data-tone="item.tone"
        >
          <span>{{ item.fromName }}</span>
          <span class="mobile-edge-type">{{ item.edge.relationship_type }}</span>
          <span>{{ item.toName }}</span>
        </li>
      </ul>

      <div class="timeline-integrated" data-testid="board-timeline">
        <TimelineTrace />
      </div>
    </section>

    <!-- Accusation CTA: the confirmation flow stays full-screen. -->
    <section
      class="board-section"
      data-testid="board-accusation"
      aria-labelledby="board-accusation-heading"
    >
      <div class="section-bar">
        <h2 id="board-accusation-heading" class="section-heading">发起指控</h2>
        <p class="section-note">{{ accusationNote }}</p>
      </div>
      <button
        type="button"
        class="board-accuse-btn"
        data-testid="board-accusation-submit"
        :disabled="!canAccuse || game.busy"
        @click="game.openAccusation()"
      >
        发起指控
      </button>
    </section>
  </section>
</template>

<style scoped>
.murder-board {
  position: relative;
  z-index: 1;
  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  display: grid;
  gap: 16px;
  padding: 16px 20px 24px;
  border-radius: 12px;
  border: 1px solid var(--tm-border);
  background-color: var(--tm-cork);
  background-image:
    radial-gradient(
      ellipse 70% 55% at 50% 35%,
      color-mix(in srgb, var(--tm-amber) 6%, transparent),
      transparent 72%
    ),
    radial-gradient(color-mix(in srgb, var(--tm-paper) 5%, transparent) 1px, transparent 1px),
    radial-gradient(color-mix(in srgb, var(--tm-ink) 38%, transparent) 1px, transparent 1px);
  background-size:
    100% 100%,
    14px 14px,
    19px 19px;
  background-position:
    0 0,
    0 0,
    7px 9px;
  box-shadow: var(--tm-shadow-paper);
  overflow-x: clip;
}

.board-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--tm-border);
}

.board-identity {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.lobby-return-btn {
  min-height: 44px;
  padding: 0 14px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: 6px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  font-size: 0.86rem;
  font-weight: 600;
  cursor: pointer;
  transition:
    transform var(--tm-motion-duration),
    border-color var(--tm-motion-duration),
    box-shadow var(--tm-motion-duration);
}

.lobby-return-btn:hover {
  border-color: var(--tm-amber);
  transform: translateY(-1px);
  box-shadow: var(--tm-shadow-polaroid);
}

.board-title {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: clamp(1.2rem, 2.2vw, 1.55rem);
  color: var(--tm-paper);
  line-height: 1.25;
}

.board-phase-tag {
  padding: 3px 10px;
  border-radius: 4px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
  color: var(--tm-amber);
  font-size: 0.8rem;
  font-weight: 600;
}

.board-metrics {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.metric-pill {
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--tm-cork-elevated);
  border: 1px solid var(--tm-border);
  color: var(--tm-text-muted);
  font-size: 0.82rem;
  font-variant-numeric: tabular-nums;
}

.metric-pill strong {
  color: var(--tm-paper);
}

.enter-3d-btn {
  min-height: 44px;
  padding: 0 18px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font: inherit;
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--tm-ink);
  background: var(--tm-amber);
  border: 1px solid var(--tm-amber);
  border-radius: 999px;
  cursor: pointer;
  box-shadow: var(--tm-shadow-polaroid);
  transition:
    transform var(--tm-motion-duration),
    box-shadow var(--tm-motion-duration),
    border-color var(--tm-motion-duration);
}

.enter-3d-btn:hover {
  transform: translateY(-1px);
  border-color: var(--tm-paper);
}

.btn-icon {
  width: 17px;
  height: 17px;
  flex-shrink: 0;
}

/* Briefing stack */
.briefing-stack {
  position: relative;
  isolation: isolate;
  display: grid;
  justify-items: center;
  gap: 8px;
  padding-top: 6px;
}

.briefing-card {
  position: relative;
  box-sizing: border-box;
  width: min(720px, 100%);
  padding: 12px 18px;
  background-color: var(--tm-parchment);
  color: var(--tm-ink);
  border: 1px solid var(--tm-parchment-edge);
  border-radius: 4px;
  box-shadow: var(--tm-shadow-paper);
}

.briefing-card::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--tm-parchment-edge);
  border-radius: 4px;
  transform: rotate(-1.2deg) translateY(3px);
}

.board-pushpin {
  position: absolute;
  top: -11px;
  left: 50%;
  width: 22px;
  height: 22px;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(
    circle at 35% 30%,
    color-mix(in srgb, var(--tm-paper) 55%, var(--tm-pin)),
    var(--tm-pin) 62%,
    color-mix(in srgb, var(--tm-ink) 45%, var(--tm-pin)) 100%
  );
  box-shadow: var(--tm-shadow-polaroid);
}

.briefing-inner {
  display: grid;
  justify-items: center;
  gap: 6px;
  padding: 8px 14px;
  border: 1px solid var(--tm-parchment-muted);
  outline: 1px solid var(--tm-parchment-edge);
  outline-offset: 3px;
  text-align: center;
}

.briefing-heading {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: clamp(1.1rem, 2vw, 1.35rem);
  font-weight: 700;
  color: var(--tm-ink);
}

.briefing-body {
  margin: 0;
  max-width: 58ch;
  font-size: 0.94rem;
  line-height: 1.65;
  color: var(--tm-ink);
}

.briefing-divider {
  width: min(360px, 90%);
  border-top: 1px dashed var(--tm-parchment-muted);
  margin: 4px 0 2px;
}

.prologue-replay-btn {
  min-height: 44px;
  padding: 0 14px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font: inherit;
  font-size: 0.88rem;
  font-weight: 700;
  color: var(--tm-ink);
  background: color-mix(in srgb, var(--tm-parchment-edge) 55%, var(--tm-parchment));
  border: 1px solid var(--tm-parchment-muted);
  border-radius: 4px;
  cursor: pointer;
  transition:
    transform var(--tm-motion-duration),
    border-color var(--tm-motion-duration);
}

.prologue-replay-btn:hover {
  transform: translateY(-1px);
  border-color: var(--tm-ink);
}

.prologue-replay-btn:focus-visible {
  outline: 2px solid var(--tm-ink);
  outline-offset: 2px;
}

.next-step-tape {
  box-sizing: border-box;
  max-width: min(760px, 100%);
  padding: 9px 18px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background-color: var(--tm-tape);
  color: var(--tm-ink);
  font-size: 0.88rem;
  line-height: 1.45;
  border-radius: 2px;
  box-shadow: var(--tm-shadow-polaroid);
}

/* Polaroid Relationship Board */
.relationship-section,
.scenes-section,
.board-section {
  display: grid;
  gap: 12px;
  min-width: 0;
}

.relationship-section {
  position: relative;
}

.case-threads {
  position: absolute;
  inset: 0;
  z-index: 2;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

.case-threads path {
  fill: none;
  stroke: color-mix(in srgb, var(--tm-crimson) 55%, transparent);
  stroke-width: 1;
  opacity: 0.34;
}

.case-threads path.is-conflict {
  stroke: var(--tm-crimson-text);
  stroke-width: 1.4;
  opacity: 0.58;
}

.relationship-section > .section-bar,
.polaroid-stage,
.mobile-edge-list {
  position: relative;
  z-index: 3;
}

.timeline-integrated .trace-head,
.timeline-integrated .trace-time,
.timeline-integrated .trace-rail,
.timeline-integrated .trace-card,
.timeline-integrated .trace-empty {
  position: relative;
  z-index: 3;
}

.section-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px 12px;
}

.section-heading {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.08rem;
  color: var(--tm-amber);
}

.section-note {
  margin: 0;
  font-size: 0.82rem;
  color: var(--tm-text-muted);
}

.timeline-integrated {
  min-width: 0;
  margin-top: 4px;
}

.board-accuse-btn {
  width: fit-content;
  min-height: 46px;
  padding: 10px 22px;
  border: 1px solid var(--tm-crimson);
  border-radius: 8px;
  background: var(--tm-crimson-solid);
  color: var(--tm-paper);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
  transition:
    transform var(--tm-motion-duration),
    border-color var(--tm-motion-duration);
}

.board-accuse-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  border-color: var(--tm-paper);
}

.board-accuse-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.polaroid-stage {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  min-height: 600px;
  border-radius: 10px;
  border: 1px solid var(--tm-border);
  background: color-mix(in srgb, var(--tm-ink) 32%, var(--tm-cork));
  overflow: hidden;
}

.string-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.relation-string {
  fill: none;
  stroke: var(--tm-crimson);
  stroke-width: 2.8;
  stroke-linecap: round;
  opacity: 0.88;
}

.relation-string[data-tone='testimony'] {
  stroke: var(--tm-amber);
  stroke-dasharray: 8 6;
}

.relation-string[data-tone='conflict'] {
  stroke: var(--tm-crimson-text);
  stroke-width: 3.4;
  stroke-dasharray: 6 4;
}

.edge-pill {
  position: absolute;
  z-index: 2;
  transform: translate(-50%, -50%);
  padding: 3px 10px;
  border-radius: 4px;
  background: var(--tm-cork-elevated);
  border: 1px solid var(--tm-border);
  color: var(--tm-paper);
  font-size: 0.78rem;
  font-weight: 600;
  white-space: nowrap;
  box-shadow: var(--tm-shadow-polaroid);
  pointer-events: auto;
}

.edge-pill[data-tone='testimony'] {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
}

.edge-pill[data-tone='conflict'] {
  border-color: var(--tm-crimson-text);
  color: var(--tm-crimson-text);
}

.polaroid-card {
  position: absolute;
  z-index: 3;
  box-sizing: border-box;
  width: clamp(130px, 14vw, 158px);
  padding: 8px 8px 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  text-align: center;
  font: inherit;
  background: var(--tm-parchment);
  color: var(--tm-ink);
  border: 2px solid var(--tm-parchment-edge);
  border-radius: 3px;
  box-shadow: var(--tm-shadow-polaroid);
  transform: translate(-50%, -50%) rotate(var(--card-rot));
  transition:
    transform var(--tm-motion-duration),
    box-shadow var(--tm-motion-duration),
    border-color var(--tm-motion-duration);
}

.polaroid-card.is-victim {
  z-index: 4;
  width: clamp(144px, 15.5vw, 174px);
  border-color: var(--tm-crimson-solid);
}

.polaroid-card.is-interactive {
  cursor: pointer;
}

.polaroid-card.is-interactive:hover:not(:disabled),
.polaroid-card.is-interactive:focus-visible {
  z-index: 6;
  border-color: var(--tm-amber);
  transform: translate(-50%, -50%) scale(1.04) rotate(0deg);
}

.polaroid-card.is-interactive:focus-visible {
  outline: 2px solid var(--tm-amber);
  outline-offset: 3px;
}

.polaroid-card.is-interactive:disabled {
  opacity: 0.75;
  cursor: not-allowed;
}

.card-pin {
  position: absolute;
  top: -7px;
  left: 50%;
  width: 14px;
  height: 14px;
  transform: translateX(-50%);
  border-radius: 50%;
  background: var(--tm-pin);
  box-shadow: var(--tm-shadow-polaroid);
}

.role-tape {
  position: absolute;
  top: -8px;
  left: -10px;
  padding: 2px 9px;
  border-radius: 2px;
  font-size: 0.74rem;
  font-weight: 700;
  transform: rotate(-14deg);
  box-shadow: var(--tm-shadow-polaroid);
}

.is-victim-tape {
  background: var(--tm-crimson-solid);
  color: var(--tm-paper);
}

.is-suspect-tape {
  background: var(--tm-tape);
  color: var(--tm-ink);
}

.photo-frame {
  display: block;
  width: 100%;
  aspect-ratio: 1 / 1;
  overflow: hidden;
  border-radius: 2px;
  background: var(--tm-cork-elevated);
  border: 1px solid var(--tm-parchment-muted);
}

.photo-frame img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 18%;
}

.silhouette-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  color: var(--tm-paper);
  background: radial-gradient(circle at 50% 35%, var(--tm-cork-elevated), var(--tm-surface) 85%);
}

.silhouette-svg {
  width: 78%;
  height: 78%;
}

.silhouette-initial {
  position: absolute;
  bottom: 6px;
  right: 8px;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 0.85rem;
  color: var(--tm-amber);
}

.card-caption {
  display: grid;
  gap: 1px;
  width: 100%;
}

.card-name {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1rem;
  color: var(--tm-ink);
  line-height: 1.2;
}

.card-role {
  font-size: 0.74rem;
  color: var(--tm-parchment-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
}

.state-chip {
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 0.74rem;
  font-weight: 600;
  background: var(--tm-surface);
  color: var(--tm-paper);
}

.state-chip[data-tone='tense'] {
  background: var(--tm-cork-elevated);
  color: var(--tm-amber);
  border: 1px solid var(--tm-amber);
}

.state-chip[data-tone='shaken'] {
  background: var(--tm-crimson-solid);
  color: var(--tm-paper);
}

.talk-cue {
  padding: 2px 7px;
  border-radius: 4px;
  background: var(--tm-amber);
  color: var(--tm-ink);
  font-size: 0.72rem;
  font-weight: 700;
}

.victim-badge {
  padding: 2px 8px;
  border-radius: 4px;
  background: var(--tm-tape);
  color: var(--tm-ink);
  font-size: 0.74rem;
  font-weight: 600;
}

.board-empty {
  margin: 0;
  padding: 24px 16px;
  text-align: center;
  color: var(--tm-text-muted);
  background: var(--tm-cork-elevated);
  border: 1px dashed var(--tm-border);
  border-radius: 8px;
}

.mobile-edge-list {
  display: none;
  list-style: none;
  margin: 0;
  padding: 0;
  gap: 6px;
}

.mobile-edge-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--tm-cork-elevated);
  border: 1px solid var(--tm-border);
  font-size: 0.82rem;
  color: var(--tm-paper);
}

.mobile-edge-type {
  padding: 1px 8px;
  border-radius: 4px;
  background: var(--tm-tape);
  color: var(--tm-ink);
  font-weight: 700;
}

/* Integrated Floorplan / Scene Survey host: the paper sheet is the surface, so the
   host adds no card chrome of its own. */
.scenes-host :deep(#floorplan.inline) {
  max-width: 940px;
  width: 100%;
  margin: 0 auto;
  background: transparent;
  border: 0;
  border-radius: 0;
}

.scenes-host :deep(.scene-tab) {
  min-height: 44px;
  padding: 6px 14px;
  transition:
    border-color var(--tm-motion-duration),
    transform var(--tm-motion-duration);
}

.scenes-host :deep(.actions .el-button) {
  min-height: 44px;
}

@media (max-width: 760px) {
  .murder-board {
    padding: 14px 12px 20px;
    gap: 16px;
  }

  .polaroid-stage {
    min-height: 0;
    padding: 16px 12px;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(144px, 1fr));
    gap: 18px 12px;
    justify-items: center;
    overflow: visible;
  }

  .string-layer,
  .edge-pill {
    display: none;
  }

  .polaroid-card,
  .polaroid-card.is-victim {
    position: relative;
    left: auto !important;
    top: auto !important;
    width: 100%;
    max-width: 210px;
    transform: none;
  }

  .polaroid-card.is-interactive:hover:not(:disabled),
  .polaroid-card.is-interactive:focus-visible {
    transform: translateY(-2px);
  }

  .mobile-edge-list {
    display: grid;
  }
}

@media (prefers-reduced-motion: reduce) {
  .briefing-card::before,
  .role-tape,
  .enter-3d-btn:hover,
  .prologue-replay-btn:hover {
    transform: none;
  }

  .polaroid-card,
  .polaroid-card.is-interactive:hover:not(:disabled),
  .polaroid-card.is-interactive:focus-visible {
    transform: translate(-50%, -50%);
  }
}

@media (max-width: 760px) and (prefers-reduced-motion: reduce) {
  .polaroid-card,
  .polaroid-card.is-interactive:hover:not(:disabled),
  .polaroid-card.is-interactive:focus-visible {
    transform: none;
  }
}
</style>
