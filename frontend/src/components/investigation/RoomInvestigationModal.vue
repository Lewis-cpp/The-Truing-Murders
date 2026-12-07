<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'
import ScenePanel from './ScenePanel.vue'

const game = useGameStore()
const stage = useStageStore()
const el = ref<HTMLElement | null>(null)
let returnTo: HTMLElement | null = null

const scene = computed(
  () => game.view?.scenes.find((item) => item.scene_id === stage.roomSceneId) ?? null,
)
const progress = computed(() => {
  if (!scene.value) return { done: 0, total: 0 }
  return {
    done: scene.value.actions.filter((action) => action.completed).length,
    total: scene.value.actions.length,
  }
})

function close() {
  stage.closeRoom()
}

watch(
  () => stage.roomSceneId,
  (now) => {
    if (now) {
      returnTo = document.activeElement as HTMLElement | null
      void nextTick(() => el.value?.focus())
    } else if (returnTo?.isConnected) {
      returnTo.focus()
      returnTo = null
    }
  },
)
</script>

<template>
  <div
    v-if="scene && !stage.world3d && stage.mode === 'scene'"
    class="room-backdrop"
    @click.self="close"
  >
    <section
      ref="el"
      class="room-window tm-panel"
      role="dialog"
      aria-modal="true"
      :aria-label="`${scene.name}勘查`"
      tabindex="-1"
      @keydown.esc.stop="close"
    >
      <header class="room-head">
        <div>
          <p class="eyebrow">现场勘查</p>
          <h2 class="room-title">
            {{ scene.name }}
            <span class="room-progress">{{ progress.done }}/{{ progress.total }}</span>
          </h2>
        </div>
        <button
          type="button"
          class="room-close"
          data-testid="close-room"
          aria-label="关闭勘查窗口"
          @click="close"
        >
          ×
        </button>
      </header>

      <!-- Room background art is not authored yet; keep a neutral placeholder frame. -->
      <div class="room-art" data-testid="room-backdrop" aria-hidden="true" />

      <p class="room-description">{{ scene.description }}</p>
      <ScenePanel actions-only />
    </section>
  </div>
</template>

<style scoped>
.room-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgb(4 7 11 / 72%);
  backdrop-filter: blur(3px);
}

.room-window {
  box-sizing: border-box;
  width: min(760px, 100%);
  max-height: min(86vh, 820px);
  overflow-y: auto;
  padding: 18px;
  display: grid;
  gap: 14px;
  box-shadow: 0 24px 70px rgb(0 0 0 / 65%);
}

.room-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.room-title {
  margin: 2px 0 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.4rem;
}

.room-progress {
  margin-left: 10px;
  color: var(--tm-amber);
  font-family: inherit;
  font-size: 0.95rem;
  font-variant-numeric: tabular-nums;
}

.room-close {
  width: 44px;
  height: 44px;
  flex: 0 0 auto;
  border: 1px solid var(--tm-border);
  border-radius: 6px;
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  font: inherit;
  font-size: 1.35rem;
  line-height: 1;
  cursor: pointer;
}

.room-close:hover {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
}

/* Reserved frame for room art; intentionally blank until scene backgrounds exist. */
.room-art {
  min-height: 220px;
  border: 1px dashed var(--tm-border);
  border-radius: 10px;
  background:
    radial-gradient(
      circle at 50% 45%,
      color-mix(in srgb, var(--tm-amber) 12%, transparent),
      transparent 55%
    ),
    linear-gradient(145deg, var(--tm-ink), var(--tm-cork-elevated));
}

.room-description {
  margin: 0;
  color: var(--tm-text-muted);
  line-height: 1.6;
}
</style>
