<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { ElButton } from 'element-plus'
import { useStageStore, type DossierTab } from '../../stores/stage'
import EvidencePanel from '../evidence/EvidencePanel.vue'
import SuspectRoster from './SuspectRoster.vue'
import CaseBoard from '../reasoning/CaseBoard.vue'

const stage = useStageStore()
const tabs: { id: DossierTab; label: string }[] = [
  { id: 'evidence', label: '证物与证词' },
  { id: 'suspects', label: '人物' },
  { id: 'board', label: '关系与时间线' },
]
const el = ref<HTMLElement | null>(null)
// Opening moves focus into the drawer; closing hands it back to what opened it.
let returnTo: HTMLElement | null = null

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
      class="dossier"
      aria-label="侦探背包与卷宗"
      tabindex="-1"
      @keydown.esc="stage.dossier = null"
    >
      <div class="dossier-head">
        <h2 class="sr-only">侦探背包</h2>
        <div class="hud-actions">
          <ElButton
            v-for="tab in tabs"
            :key="tab.id"
            :data-testid="tab.id === 'evidence' ? undefined : `dossier-${tab.id}`"
            :type="stage.dossier === tab.id ? 'primary' : undefined"
            :aria-pressed="stage.dossier === tab.id"
            @click="stage.dossier = tab.id"
          >
            {{ tab.label }}
          </ElButton>
        </div>
        <ElButton data-testid="close-dossier" @click="stage.dossier = null">收起 [B]</ElButton>
      </div>
      <div v-show="stage.dossier === 'evidence'"><EvidencePanel /></div>
      <div v-show="stage.dossier === 'suspects'"><SuspectRoster /></div>
      <div v-show="stage.dossier === 'board'"><CaseBoard /></div>
    </aside>
  </Transition>
</template>
