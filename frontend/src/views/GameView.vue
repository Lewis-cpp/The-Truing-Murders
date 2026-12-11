<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ElAlert, ElButton, ElSkeleton } from 'element-plus'
import { useAudio } from '../composables/useAudio'
import { useGameStore } from '../stores/game'
import { useStageStore } from '../stores/stage'
import { WORLD_CASE_ID } from '../world3d/floorplan'
import StartPanel from '../components/game/StartPanel.vue'
import MainMenu from '../components/game/MainMenu.vue'
import BootScreen from '../components/game/BootScreen.vue'
import ReviewPanel from '../components/game/ReviewPanel.vue'
import InterrogationPanel from '../components/interrogation/InterrogationPanel.vue'
import AccusationForm from '../components/reasoning/AccusationForm.vue'
import StageBackdrop from '../components/stage/StageBackdrop.vue'
import InstituteWorld3D from '../components/explore/InstituteWorld3D.vue'
import ExploreHud from '../components/explore/ExploreHud.vue'
import FloorplanOverlay from '../components/explore/FloorplanOverlay.vue'
import InspectOverlay from '../components/explore/InspectOverlay.vue'
import RoomInvestigationPage from '../components/investigation/RoomInvestigationPage.vue'
import MurderBoard from '../components/stage/MurderBoard.vue'
import DetectiveNotes from '../components/stage/DetectiveNotes.vue'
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
  audio.syncAmbient()
  try {
    sessionStorage.setItem(bootKey, '1')
  } catch {
    // The animation still completes when browser storage is disabled.
  }
}

function onBackpackKey(event: KeyboardEvent) {
  if (
    event.repeat ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    booting.value ||
    stage.mode === 'lobby' ||
    stage.prologueOpen ||
    stage.settingsOpen ||
    stage.floorplanOpen ||
    stage.inspect ||
    stage.peekEvidenceId
  )
    return
  if (event.key === 'Escape' && stage.dossier) {
    event.preventDefault()
    stage.dossier = null
    return
  }
  if (event.code !== 'KeyB' || isTypingTarget(event.target)) return
  event.preventDefault()
  stage.dossier = stage.dossier ? null : 'evidence'
}

// Decoupled from lobby: 3D only belongs to an active session of WORLD_CASE_ID.
const has3d = computed(() => Boolean(game.view && game.view.session.case_id === WORLD_CASE_ID))
const caseKey = computed(() => game.view?.session.case_id ?? WORLD_CASE_ID)
const showWorld3d = computed(
  () => has3d.value && stage.mode !== 'lobby' && stage.viewMode === 'world3d',
)
const showBoard = computed(
  () => stage.mode === 'scene' && (!has3d.value || stage.viewMode === 'board' || !stage.world3d),
)

const evidenceCount = computed(() => game.view?.evidence.length ?? 0)
const timelineConflictCount = computed(() => {
  const seen = new Set<string>()
  for (const item of game.view?.timeline.items ?? []) {
    for (const conflict of item.known_conflicts) {
      seen.add([item.timeline_event_id, conflict.id].sort().join('::'))
    }
  }
  return seen.size
})
const canAccuse = computed(
  () => game.view?.session.available_actions.includes('OPEN_ACCUSATION') ?? false,
)

function unlockAudio() {
  audio.unlock(!booting.value)
}

// Starting an interrogation from the roster or board hands the whole stage to it.
watch(
  () => game.view?.session.active_npc_id,
  (npcId) => {
    if (npcId) {
      stage.dossier = null
      stage.notesOpen = false
    }
  },
)

watch(
  () => stage.mode,
  (mode) => {
    if (mode !== 'scene') stage.notesOpen = false
  },
)

// Open the 1-act prologue only when starting or restarting into a fresh game (not when
// init() restores an existing session on page reload).
watch(
  () => game.view?.session.session_id,
  (nextId, prevId) => {
    const session = game.view?.session
    if (!game.loading && nextId && nextId !== prevId) {
      stage.enterCase()
      if (session?.phase === 'INVESTIGATION' && session.state_version === 1)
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
  <main
    class="game"
    :class="{ 'is-3d': stage.world3d, 'is-board': showBoard }"
    :inert="booting || undefined"
  >
    <!-- The live 3D floor is mounted only for 3D-capable active sessions in world3d viewMode. -->
    <StageBackdrop v-if="!stage.world3d" />
    <InstituteWorld3D v-if="showWorld3d" :key="caseKey" />
    <ExploreHud v-if="game.view && stage.mode !== 'lobby' && !showBoard" />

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
    <MainMenu v-else-if="stage.homeOpen" />
    <StartPanel v-else-if="(!game.view || stage.lobbyOpen) && !game.error" />
    <template v-else-if="game.view && stage.mode !== 'lobby'">
      <!-- Accusation and review float over the paused floor like a darkened room. -->
      <div v-if="stage.mode !== 'scene' && stage.mode !== 'interrogation'" class="cinema">
        <div class="cinema-inner">
          <ReviewPanel v-if="stage.mode === 'review'" />
          <AccusationForm v-else-if="stage.mode === 'accusation'" />
        </div>
      </div>
      <!-- 审讯是全屏 ADV：立绘、台词与卷宗窄条直接压在暂停的场景上。 -->
      <InterrogationPanel
        v-else-if="stage.mode === 'interrogation'"
        :key="game.view.session.session_id"
        :live3d="showWorld3d"
      />
      <template v-else>
        <template v-if="showBoard">
          <!-- Settings and status sit at the top of the page and scroll away with it. -->
          <ExploreHud docked />
          <div class="board-workspace">
            <MurderBoard :has3d="has3d">
              <template #scenes>
                <FloorplanOverlay />
              </template>
            </MurderBoard>
          </div>
        </template>
        <template v-else>
          <FloorplanOverlay />
          <DetectiveNotes />
        </template>
        <InspectOverlay />
        <RoomInvestigationPage />

        <!-- Persistent dock: 3D exploration only; the 2D board carries the same tools as sections. -->
        <nav
          v-if="stage.world3d"
          class="action-dock"
          data-testid="action-dock"
          aria-label="案件底部工具栏"
        >
          <div class="action-dock-inner">
            <button
              type="button"
              class="dock-btn"
              data-testid="dock-evidence"
              :aria-pressed="stage.dossier === 'evidence'"
              :aria-expanded="stage.dossier === 'evidence'"
              @click="stage.toggleDossier('evidence')"
            >
              <svg
                class="dock-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
              </svg>
              <span>证物与证词</span>
              <span v-if="evidenceCount > 0" class="dock-badge">{{ evidenceCount }}</span>
            </button>

            <button
              type="button"
              class="dock-btn"
              data-testid="dock-timeline"
              :aria-pressed="stage.dossier === 'board'"
              @click="stage.toggleDossier('board')"
            >
              <svg
                class="dock-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
                focusable="false"
              >
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span>关系与时间线</span>
              <span v-if="timelineConflictCount > 0" class="dock-badge is-alert">
                {{ timelineConflictCount }}处矛盾
              </span>
            </button>

            <button
              type="button"
              class="dock-btn"
              data-testid="dock-notes"
              :aria-controls="stage.notesOpen ? 'detective-notes' : undefined"
              :aria-expanded="stage.notesOpen"
              :aria-pressed="stage.notesOpen"
              @click="stage.toggleNotes()"
            >
              <svg
                class="dock-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <span>{{ stage.notesOpen ? '收起随笔' : '案件随笔' }}</span>
            </button>

            <button
              type="button"
              class="dock-btn is-accusation"
              data-testid="dock-accusation"
              :disabled="!canAccuse || game.busy"
              @click="game.openAccusation()"
            >
              <svg
                class="dock-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
                <path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
                <path d="M7 21h10" />
                <path d="M12 3v18" />
                <path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />
              </svg>
              <span>发起指控</span>
            </button>
          </div>
        </nav>
      </template>
      <DossierDrawer v-if="stage.mode !== 'interrogation' && (stage.world3d || stage.dossier)" />
    </template>
    <PrologueOverlay />
    <SettingsModal />
  </main>
  <BootScreen v-if="booting" @complete="finishBoot" />
</template>

<style scoped>
/* Board mode: the docked top bar is part of the page flow and scrolls with it. */
.game.is-board {
  padding: 0 16px 72px;
}

.board-workspace {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  margin-top: 8px;
  padding-bottom: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}

.action-dock {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 1250;
  padding: 10px 16px;
  box-sizing: border-box;
  background: color-mix(in srgb, var(--tm-ink) 94%, transparent);
  border-top: 1px solid var(--tm-border);
  backdrop-filter: blur(8px);
}

.action-dock-inner {
  max-width: 1408px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.dock-btn {
  min-height: 44px;
  padding: 8px 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font: inherit;
  font-size: 0.92rem;
  font-weight: 600;
  color: var(--tm-paper);
  background: var(--tm-cork-elevated);
  border: 1px solid var(--tm-border);
  border-radius: 8px;
  cursor: pointer;
  transition:
    transform var(--tm-motion-duration),
    border-color var(--tm-motion-duration),
    box-shadow var(--tm-motion-duration);
}

.dock-btn:hover:not(:disabled) {
  border-color: var(--tm-amber);
  transform: translateY(-1px);
}

.dock-btn[aria-pressed='true'] {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
  box-shadow: var(--tm-shadow-polaroid);
}

.dock-btn.is-accusation {
  background: var(--tm-crimson-solid);
  border-color: var(--tm-crimson);
  color: var(--tm-paper);
}

.dock-btn.is-accusation:hover:not(:disabled) {
  border-color: var(--tm-paper);
}

.dock-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.dock-icon {
  width: 17px;
  height: 17px;
  flex-shrink: 0;
}

.dock-badge {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--tm-surface);
  border: 1px solid var(--tm-border);
  color: var(--tm-amber);
  font-size: 0.76rem;
  font-variant-numeric: tabular-nums;
}

.dock-badge.is-alert {
  background: var(--tm-crimson-solid);
  border-color: var(--tm-crimson);
  color: var(--tm-paper);
}

@media (max-width: 760px) {
  .game.is-board {
    padding: 0 10px 16px;
  }

  .action-dock {
    position: sticky;
    margin: 16px -16px -72px;
    padding: 10px 12px;
  }

  .action-dock-inner {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .dock-btn {
    font-size: 0.84rem;
    padding: 8px 10px;
  }
}

@media (max-height: 500px) {
  .board-workspace {
    padding-bottom: 16px;
  }

  .action-dock {
    position: sticky;
    margin: 16px -16px -72px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .dock-btn:hover:not(:disabled) {
    transform: none;
  }
}
</style>
