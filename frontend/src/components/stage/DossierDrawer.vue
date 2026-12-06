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
      // Opened from the 3D view (nothing focused): closing lands on the HUD's dossier button,
      // so the next Tab moves on through the HUD instead of reopening the drawer.
      const active = document.activeElement as HTMLElement | null
      returnTo =
        active && active !== document.body
          ? active
          : document.querySelector<HTMLElement>('[data-testid="dossier-evidence"]')
      void nextTick(() => el.value?.focus())
    } else if (!now && before) {
      if (returnTo?.isConnected) returnTo.focus()
      returnTo = null
    }
  },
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
      aria-label="侦探卷宗"
      tabindex="-1"
      @keydown.esc="stage.dossier = null"
    >
      <div class="dossier-banner">
        <p class="eyebrow">侦探卷宗档案</p>
        <ElButton data-testid="close-dossier" size="small" @click="stage.dossier = null">
          收起卷宗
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
      <div v-show="stage.dossier === 'evidence'"><EvidencePanel /></div>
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
