<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ElButton, ElTag } from 'element-plus'
import { stateLabel } from '../../assets/stageManifest'
import { useGameStore } from '../../stores/game'
import { useStageStore, type DossierTab } from '../../stores/stage'
import EvidencePanel from '../evidence/EvidencePanel.vue'
import SuspectRoster from './SuspectRoster.vue'
import CaseBoard from '../reasoning/CaseBoard.vue'

const game = useGameStore()
const stage = useStageStore()
const tabs: { id: DossierTab; label: string }[] = [
  { id: 'evidence', label: '证物与证词' },
  { id: 'suspects', label: '人物' },
  { id: 'board', label: '关系与时间线' },
]
const el = ref<HTMLElement | null>(null)
// Opening moves focus into the drawer; closing hands it back to what opened it.
let returnTo: HTMLElement | null = null

const tabCounts = computed<Record<DossierTab, number>>(() => ({
  evidence: game.view?.evidence.length ?? 0,
  suspects: game.view?.npcs.length ?? 0,
  board: game.view?.timeline.items.length ?? 0,
}))
const canInterrogate = computed(
  () => game.view?.session.available_actions.includes('SET_INTERROGATION') ?? false,
)

watch(
  () => stage.dossier,
  (now, before) => {
    if (now && !before) {
      // Opened from the 3D view (nothing focused): closing lands on the bottom dock's
      // evidence button, so the next Tab moves on through the stage controls.
      const active = document.activeElement as HTMLElement | null
      returnTo =
        active && active !== document.body
          ? active
          : document.querySelector<HTMLElement>('[data-testid="dock-evidence"]')
      void nextTick(() => el.value?.focus())
    } else if (!now && before) {
      if (returnTo?.isConnected) returnTo.focus()
      returnTo = null
    }
  },
  { immediate: true },
)
</script>

<template>
  <!-- Not modal and always mounted: the stage stays usable beside it (citing evidence
       into the accusation form), and the chart keeps its state between openings. -->
  <Transition name="dossier-slide">
    <aside
      v-show="stage.dossier"
      id="dossier"
      ref="el"
      class="dossier dossier-tactile"
      aria-label="侦探背包与卷宗"
      tabindex="-1"
    >
      <div class="dossier-banner">
        <p class="eyebrow">侦探卷宗档案</p>
        <ElButton data-testid="close-dossier" size="small" @click="stage.dossier = null">
          收起卷宗 [B / Esc]
        </ElButton>
      </div>
      <div class="dossier-head">
        <div class="hud-actions" role="group" aria-label="卷宗分类">
          <ElButton
            v-for="tab in tabs"
            :key="tab.id"
            :data-testid="tab.id === 'evidence' ? undefined : `dossier-${tab.id}`"
            :type="stage.dossier === tab.id ? 'primary' : undefined"
            :aria-pressed="stage.dossier === tab.id"
            @click="stage.dossier = tab.id"
          >
            <span>{{ tab.label }}</span>
            <span v-if="tabCounts[tab.id] > 0" class="tab-count">{{ tabCounts[tab.id] }}</span>
          </ElButton>
        </div>
      </div>
      <div v-show="stage.dossier === 'evidence'">
        <details v-if="stage.interviewQuotes.length" class="recorded-quotes">
          <summary>已标记的证词（{{ stage.interviewQuotes.length }}）</summary>
          <blockquote
            v-for="quote in stage.interviewQuotes"
            :key="quote.id"
            data-testid="dossier-interview-quote"
          >
            <strong>{{ quote.speaker }}</strong>
            <p>{{ quote.text }}</p>
          </blockquote>
        </details>
        <EvidencePanel />
      </div>
      <div v-show="stage.dossier === 'suspects'">
        <SuspectRoster v-if="stage.dossier === 'suspects'" />
        <!-- Keep npc-list/npc-* state metadata attached while closed without duplicating
             MurderBoard's data-testid="talk-{npcId}" controls in Playwright strict mode. -->
        <ul v-else data-testid="npc-list" class="sr-only">
          <li v-for="npc in game.view?.npcs" :key="npc.npc_id" :data-testid="`npc-${npc.npc_id}`">
            <span>{{ npc.name }}</span>
            <ElTag size="small">{{ stateLabel(npc.display_state) }}</ElTag>
            <ElButton
              v-if="!npc.is_active"
              size="small"
              :disabled="!canInterrogate || game.busy"
              @click="game.talk(npc.npc_id)"
            >
              审讯
            </ElButton>
          </li>
        </ul>
      </div>
      <div v-show="stage.dossier === 'board'"><CaseBoard /></div>
    </aside>
  </Transition>
</template>

<style scoped>
.recorded-quotes {
  margin-bottom: 12px;
  padding: 8px 12px;
  border: 1px solid var(--tm-border);
}
.recorded-quotes summary {
  cursor: pointer;
  color: var(--tm-paper);
}
.recorded-quotes blockquote {
  margin: 10px 0;
  padding-left: 12px;
  border-left: 2px solid var(--tm-amber);
  overflow-wrap: anywhere;
}
.recorded-quotes p {
  margin: 4px 0;
  white-space: pre-wrap;
}
.dossier-tactile {
  background: var(--tm-surface);
  border-left: 1px solid var(--tm-border);
  box-shadow: var(--tm-shadow-paper);
}

.dossier-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 10px;
  margin-bottom: 10px;
  border-bottom: 1px solid var(--tm-border);
}

.tab-count {
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  border: 1px solid var(--tm-border);
}

.dossier-head :deep(.el-button),
.dossier-banner :deep(.el-button) {
  min-height: 44px;
}
</style>
