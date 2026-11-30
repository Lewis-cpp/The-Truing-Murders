<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElButton } from 'element-plus'
import { useAudio } from '../../composables/useAudio'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

const game = useGameStore()
const stage = useStageStore()
const audio = useAudio()
const modal = ref<HTMLElement | null>(null)
let opener: HTMLElement | null = null

const volumePct = computed(() => Math.round(audio.volume.value * 100))

function close() {
  stage.settingsOpen = false
}

function onVolumeInput(event: Event) {
  const val = Number((event.target as HTMLInputElement).value)
  audio.setVolume(Number.isFinite(val) ? val / 100 : 0.55)
}

function onKeydown(event: KeyboardEvent) {
  if (stage.settingsOpen && event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}

watch(
  () => stage.settingsOpen,
  async (open) => {
    if (open) {
      opener = document.activeElement as HTMLElement | null
      window.addEventListener('keydown', onKeydown)
      await nextTick()
      modal.value?.focus()
    } else {
      window.removeEventListener('keydown', onKeydown)
      opener?.focus()
      opener = null
    }
  },
)

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeydown)
  }
})
</script>

<template>
  <div v-if="stage.settingsOpen" class="settings-backdrop" @click.self="close">
    <section
      ref="modal"
      data-testid="settings-modal"
      class="settings-modal tm-panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      tabindex="-1"
    >
      <header class="settings-head">
        <h2 id="settings-title" class="settings-title">音画与偏好设置</h2>
        <ElButton data-testid="close-settings" size="small" @click="close">关闭</ElButton>
      </header>
      <div class="settings-body">
        <label class="setting-row">
          <input
            data-testid="settings-mute"
            type="checkbox"
            :checked="audio.muted.value"
            @change="audio.setMuted(($event.target as HTMLInputElement).checked)"
          />
          <span>静音全部音效与环境音</span>
        </label>
        <label class="setting-slider">
          <span>音量（{{ volumePct }}%）</span>
          <input
            data-testid="settings-volume"
            type="range"
            min="0"
            max="100"
            :value="volumePct"
            @input="onVolumeInput"
          />
        </label>
        <label class="setting-row">
          <input
            data-testid="settings-ambient"
            type="checkbox"
            :checked="audio.ambientEnabled.value"
            @change="audio.setAmbientEnabled(($event.target as HTMLInputElement).checked)"
          />
          <span>播放雨夜环境音循环</span>
        </label>
        <div class="ai-status tm-panel">
          <p class="eyebrow">AI 演绎状态</p>
          <p class="ai-note">
            {{
              game.view?.session.generation_available === false
                ? '本局模型额度已用完，当前自动使用固定回复，推理与结案不受影响。'
                : '支持授权范围内实时角色演绎；若网络波动或超时，将自动降级为固定回复。'
            }}
          </p>
        </div>
        <div v-if="game.view" class="settings-actions">
          <ElButton data-testid="replay-prologue" size="small" @click="stage.replayPrologue()">
            重看开场序章
          </ElButton>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.settings-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1900;
  display: grid;
  place-items: center;
  padding: 16px;
  background: color-mix(in srgb, var(--tm-ink) 72%, transparent);
}
.settings-modal {
  box-sizing: border-box;
  width: 100%;
  max-width: 440px;
  padding: 18px 20px;
  box-shadow: 0 18px 48px rgb(0 0 0 / 60%);
}
.settings-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
}
.settings-title {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.2rem;
}
.settings-body {
  display: grid;
  gap: 12px;
}
.setting-row,
.setting-slider {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
}
.setting-slider {
  justify-content: space-between;
}
.setting-row input,
.setting-slider input {
  accent-color: var(--tm-amber);
}
.ai-status {
  padding: 10px 12px;
}
.ai-note {
  margin: 4px 0 0;
  font-size: 0.85rem;
  color: var(--tm-text-muted);
}
.settings-actions {
  display: flex;
  justify-content: flex-start;
}
</style>
