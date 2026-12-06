<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { ElAlert, ElButton, ElSkeleton } from 'element-plus'
import { useAudio } from '../composables/useAudio'
import { useGameStore } from '../stores/game'
import { useStageStore } from '../stores/stage'
import { WORLD_CASE_ID } from '../world3d/floorplan'
import StartPanel from '../components/game/StartPanel.vue'
import ReviewPanel from '../components/game/ReviewPanel.vue'
import InterrogationPanel from '../components/interrogation/InterrogationPanel.vue'
import AccusationForm from '../components/reasoning/AccusationForm.vue'
import StageBackdrop from '../components/stage/StageBackdrop.vue'
import InstituteWorld3D from '../components/explore/InstituteWorld3D.vue'
import ExploreHud from '../components/explore/ExploreHud.vue'
import FloorplanOverlay from '../components/explore/FloorplanOverlay.vue'
import DeviceInspectOverlay from '../components/explore/DeviceInspectOverlay.vue'
import PhysicalInspectOverlay from '../components/explore/PhysicalInspectOverlay.vue'
import DossierDrawer from '../components/stage/DossierDrawer.vue'
import DramaticFeedback from '../components/stage/DramaticFeedback.vue'
import PrologueOverlay from '../components/stage/PrologueOverlay.vue'
import SettingsModal from '../components/stage/SettingsModal.vue'

const game = useGameStore()
const stage = useStageStore()
const audio = useAudio()

// Lobby without an active session uses case_001's 3D floor as its live cover (known limitation).
const has3d = computed(() => !game.view || game.view.session.case_id === WORLD_CASE_ID)
const caseKey = computed(() => game.view?.session.case_id ?? WORLD_CASE_ID)

function unlockAudio() {
  audio.unlock()
}

// Starting an interrogation from the roster hands the whole stage to it.
watch(
  () => game.view?.session.active_npc_id,
  (npcId) => {
    if (npcId) stage.dossier = null
  },
)

// Open the 1-act prologue only when starting or restarting into a fresh game (not when
// init() restores an existing session on page reload).
watch(
  () => game.view?.session.session_id,
  (nextId, prevId) => {
    const session = game.view?.session
    if (
      !game.loading &&
      nextId &&
      nextId !== prevId &&
      session?.phase === 'INVESTIGATION' &&
      session.state_version === 1
    ) {
      stage.openPrologueIfUnseen(nextId)
    }
  },
)

onMounted(() => {
  void game.init()
  window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true })
  window.addEventListener('keydown', unlockAudio, { once: true, passive: true })
})
// Leaving the page stops the polling; a reload rebuilds it from the pending rounds.
onUnmounted(() => {
  game.stopPolling()
  window.removeEventListener('pointerdown', unlockAudio)
  window.removeEventListener('keydown', unlockAudio)
})
</script>

<template>
  <main class="game" :class="{ 'is-3d': stage.world3d }">
    <!-- The live 3D floor is the stage; the painted backdrop stands in without WebGL. -->
    <StageBackdrop v-if="!stage.world3d" />
    <InstituteWorld3D v-if="has3d" :key="caseKey" />
    <ExploreHud v-if="game.view" />

    <div class="alerts">
      <!-- In ACCUSATION the form renders the rejection itself, next to the fields it belongs to. -->
      <div v-if="game.error && stage.mode !== 'accusation'" class="feedback error" role="alert">
        <ElAlert type="error" :title="game.error" :closable="false" show-icon>
          <ElButton v-if="game.pending" size="small" :loading="game.busy" @click="game.retry()">
            重试同一操作
          </ElButton>
          <ElButton
            v-else-if="!game.view || game.stale"
            size="small"
            :loading="game.loading"
            @click="game.init()"
          >
            重新加载
          </ElButton>
        </ElAlert>
      </div>
      <div v-if="game.unsupported" class="feedback">
        <ElAlert
          type="warning"
          title="当前版本暂时无法读取此存档"
          description="存档已保留，不会被自动重置。可以在下方开始新的一局，或联系维护者升级后再继续。"
          :closable="false"
          show-icon
        />
      </div>
    </div>
    <DramaticFeedback />

    <ElSkeleton v-if="game.loading" :rows="6" animated />
    <StartPanel v-else-if="!game.view && !game.error" />
    <template v-else-if="game.view">
      <!-- Talk, accusation and review float over the paused floor like a darkened room. -->
      <div v-if="stage.mode !== 'scene'" class="cinema">
        <div class="cinema-inner">
          <ReviewPanel v-if="stage.mode === 'review'" />
          <AccusationForm v-else-if="stage.mode === 'accusation'" />
          <!-- A new game must not inherit the last game's selections. -->
          <InterrogationPanel
            v-else-if="stage.mode === 'interrogation'"
            :key="game.view.session.session_id"
          />
        </div>
      </div>
      <template v-else>
        <FloorplanOverlay />
        <DeviceInspectOverlay />
        <PhysicalInspectOverlay />
      </template>
      <DossierDrawer />
    </template>
    <PrologueOverlay />
    <SettingsModal />
  </main>
</template>
