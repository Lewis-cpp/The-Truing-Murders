<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { ElAlert, ElButton, ElSkeleton } from 'element-plus'
import { useAudio } from '../composables/useAudio'
import { useGameStore } from '../stores/game'
import { useStageStore } from '../stores/stage'
import StartPanel from '../components/game/StartPanel.vue'
import BootScreen from '../components/game/BootScreen.vue'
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
import { isTypingTarget } from '../world3d/controller'

const game = useGameStore()
const stage = useStageStore()
const audio = useAudio()
const bootKey = 'tm-boot-seen'

function shouldPlayBoot() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  try {
    return sessionStorage.getItem(bootKey) !== '1'
  } catch {
    return true
  }
}

const booting = ref(shouldPlayBoot())

function finishBoot() {
  booting.value = false
  try {
    sessionStorage.setItem(bootKey, '1')
  } catch {
    // The animation still completes when browser storage is disabled.
  }
}

function onBackpackKey(event: KeyboardEvent) {
  if (
    event.code !== 'KeyB' ||
    event.repeat ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    isTypingTarget(event.target) ||
    booting.value ||
    stage.mode === 'lobby' ||
    stage.prologueOpen ||
    stage.settingsOpen ||
    stage.floorplanOpen ||
    stage.inspect ||
    stage.peekEvidenceId
  )
    return
  event.preventDefault()
  stage.toggleDossier('evidence')
}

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
      stage.enterCase()
      stage.openPrologueIfUnseen(nextId)
    }
  },
)

onMounted(() => {
  void game.init()
  window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true })
  window.addEventListener('keydown', unlockAudio, { once: true, passive: true })
  window.addEventListener('keydown', onBackpackKey)
})
// Leaving the page stops the polling; a reload rebuilds it from the pending rounds.
onUnmounted(() => {
  game.stopPolling()
  window.removeEventListener('pointerdown', unlockAudio)
  window.removeEventListener('keydown', unlockAudio)
  window.removeEventListener('keydown', onBackpackKey)
})
</script>

<template>
  <main class="game" :class="{ 'is-3d': stage.world3d }" :inert="booting || undefined">
    <StageBackdrop v-if="!stage.world3d || stage.mode === 'lobby'" />
    <InstituteWorld3D v-if="stage.mode !== 'lobby' || stage.world3d" />
    <ExploreHud v-if="game.view && stage.mode !== 'lobby'" />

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
    <StartPanel v-else-if="stage.mode === 'lobby'" />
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
  <Transition name="boot-fade">
    <BootScreen v-if="booting" @complete="finishBoot" />
  </Transition>
</template>

<style scoped>
.boot-fade-leave-active {
  transition: opacity 650ms ease;
  pointer-events: none;
}
.boot-fade-leave-to {
  opacity: 0;
}
</style>
