<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElButton } from 'element-plus'
import type { CaseSummary } from '../../api/types'
import { useAudio } from '../../composables/useAudio'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

const game = useGameStore()
const stage = useStageStore()
const audio = useAudio()
const modal = ref<HTMLElement | null>(null)
let opener: HTMLElement | null = null

const volumePct = computed(() => Math.round(audio.volume.value * 100))
const sensitivityPct = computed(() => Math.round(stage.explore.sensitivity * 100))
const keys = [
  ['点击画面', '进入第一人称（Esc 释放鼠标）'],
  ['W A S D / 方向键', '移动，按住 Shift 快步'],
  ['鼠标 / 左键拖拽', '环顾'],
  ['E / 单击', '打开交互面板，用鼠标勘验或对话'],
  ['T', '手电筒'],
  ['B', '打开背包并显示鼠标，再按 B 或 Esc 收起并返回第一人称'],
  ['Tab', '漫游时可打开卷宗，面板中切换控件'],
  ['M', '平面图与快捷传送'],
  ['1–9', '复看证物'],
  ['F', '发起指控'],
]
const caseInfo = computed(() => {
  const session = game.view?.session
  return (
    game.cases.find(
      (c) => c.case_id === session?.case_id && c.case_version === session?.case_version,
    ) ?? game.cases[0]
  )
})
const otherCases = computed(() =>
  game.cases.filter(
    (c) => c.case_id !== caseInfo.value?.case_id || c.case_version !== caseInfo.value?.case_version,
  ),
)
// Restarting or switching cases asks twice: the first click reveals the real confirm button.
const restartArmed = ref(false)
const switchArmedId = ref<string | null>(null)

function confirmRestart() {
  const target = caseInfo.value
  restartArmed.value = false
  if (!target) return
  close()
  void game.restart(target)
}

function confirmSwitch(target: CaseSummary) {
  switchArmedId.value = null
  close()
  void game.restart(target)
}

function onSensitivityInput(event: Event) {
  const val = Number((event.target as HTMLInputElement).value)
  stage.explore.sensitivity = Number.isFinite(val) ? Math.max(0.2, Math.min(3, val / 100)) : 1
}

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
      restartArmed.value = false
      switchArmedId.value = null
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
        <label class="setting-slider">
          <span>鼠标灵敏度（{{ sensitivityPct }}%）</span>
          <input
            data-testid="settings-sensitivity"
            type="range"
            min="20"
            max="300"
            :value="sensitivityPct"
            @input="onSensitivityInput"
          />
        </label>
        <fieldset class="setting-quality">
          <legend>画面档位</legend>
          <label class="setting-row">
            <input
              v-model="stage.explore.quality"
              data-testid="settings-quality-cinematic"
              type="radio"
              value="cinematic"
            />
            <span>写实电影（软阴影 + 辉光调色）</span>
          </label>
          <label class="setting-row">
            <input
              v-model="stage.explore.quality"
              data-testid="settings-quality-performance"
              type="radio"
              value="performance"
            />
            <span>性能流畅（关闭阴影与后期）</span>
          </label>
        </fieldset>
        <details class="keymap">
          <summary>操作键位速览</summary>
          <dl>
            <template v-for="[key, what] in keys" :key="key">
              <dt>{{ key }}</dt>
              <dd>{{ what }}</dd>
            </template>
          </dl>
        </details>
        <div v-if="game.view && !stage.homeOpen" class="settings-actions">
          <ElButton
            data-testid="return-to-menu"
            size="small"
            :disabled="game.busy"
            @click="stage.openHome()"
          >
            返回案件目录
          </ElButton>
          <ElButton
            v-if="!stage.lobbyOpen"
            data-testid="settings-open-lobby"
            size="small"
            @click="stage.openLobby()"
          >
            返回卷宗大厅
          </ElButton>
          <ElButton data-testid="replay-prologue" size="small" @click="stage.replayPrologue()">
            重看开场序章
          </ElButton>
          <template v-if="caseInfo">
            <ElButton
              v-if="!restartArmed"
              size="small"
              data-testid="restart-game"
              :disabled="game.busy"
              @click="restartArmed = true"
            >
              重开
            </ElButton>
            <ElButton
              v-else
              size="small"
              type="danger"
              data-testid="confirm-restart"
              :disabled="game.busy"
              @click="confirmRestart"
            >
              确认重开（旧局保留为只读）
            </ElButton>
          </template>
          <template v-for="other in otherCases" :key="`${other.case_id}-${other.case_version}`">
            <ElButton
              v-if="switchArmedId !== other.case_id"
              size="small"
              :data-testid="`switch-case-${other.case_id}`"
              :disabled="game.busy"
              @click="switchArmedId = other.case_id"
            >
              切换至《{{ other.title }}》
            </ElButton>
            <ElButton
              v-else
              size="small"
              type="danger"
              :data-testid="`confirm-switch-${other.case_id}`"
              :disabled="game.busy"
              @click="confirmSwitch(other)"
            >
              确认切换至《{{ other.title }}》（旧局保留为只读）
            </ElButton>
          </template>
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
  flex-wrap: wrap;
  justify-content: flex-start;
  gap: 8px;
}
.settings-actions .el-button + .el-button {
  margin-left: 0;
}
.setting-quality {
  margin: 0;
  padding: 6px 10px;
  display: grid;
  gap: 4px;
  border: 1px solid var(--tm-border);
  border-radius: 4px;
}
.keymap dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 12px;
  margin: 8px 0 0;
  font-size: 0.85rem;
}
.keymap dt {
  color: var(--tm-amber);
}
.keymap dd {
  margin: 0;
  color: var(--tm-text-muted);
}
.settings-modal {
  max-height: calc(100vh - 32px);
  overflow-y: auto;
}
</style>
