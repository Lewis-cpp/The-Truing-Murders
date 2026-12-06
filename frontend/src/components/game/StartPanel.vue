<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton, ElEmpty, ElPopconfirm } from 'element-plus'
import type { CaseSummary } from '../../api/types'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

const game = useGameStore()
const stage = useStageStore()
const chosenKey = ref<string | null>(null)

function keyOf(item: CaseSummary): string {
  return `${item.case_id}:${item.case_version}`
}

const selectedKey = computed(() => {
  if (chosenKey.value && game.cases.some((c) => keyOf(c) === chosenKey.value)) {
    return chosenKey.value
  }
  return game.cases[0] ? keyOf(game.cases[0]) : null
})

watch(
  () => game.cases,
  (list) => {
    if (list.length && (!chosenKey.value || !list.some((c) => keyOf(c) === chosenKey.value))) {
      chosenKey.value = keyOf(list[0])
    }
  },
  { immediate: true },
)

function selectCase(item: CaseSummary) {
  chosenKey.value = keyOf(item)
}
</script>

<template>
  <!-- With WebGL the cover is the live archive room, slowly circled behind the card; a
       left scrim keeps the text readable over it. Without it the painted cover shows. -->
  <div v-if="stage.world3d" class="lobby-scrim" aria-hidden="true" />
  <section class="stage-lobby" :class="{ live: stage.world3d }" aria-label="开始调查">
    <div class="lobby-card tm-panel">
      <header class="lobby-head">
        <div>
          <p class="eyebrow">
            {{ stage.world3d ? 'THE TRUING MURDERS · 雨夜现场' : 'THE TRUING MURDERS' }}
          </p>
          <h1 class="lobby-title">选择案件</h1>
        </div>
        <ElButton size="small" data-testid="open-settings" @click="stage.settingsOpen = true">
          音画设置
        </ElButton>
      </header>
      <ElEmpty v-if="!game.cases.length" description="尚无已发布案件，请先在后端导入案件。" />
      <div v-else class="case-list">
        <article
          v-for="item in game.cases"
          :key="keyOf(item)"
          class="case-card"
          :class="{ selected: selectedKey === keyOf(item) }"
          :data-testid="`case-card-${item.case_id}`"
          @click="selectCase(item)"
        >
          <h2 class="case-title">{{ item.title }}</h2>
          <p class="synopsis">{{ item.synopsis }}</p>
          <div class="lobby-actions">
            <ElPopconfirm
              v-if="game.unsupported"
              title="新的一局会成为当前存档；无法读取的旧存档仍会保留。确定开始？"
              confirm-button-text="开始"
              cancel-button-text="取消"
              @confirm="game.start(item)"
            >
              <template #reference>
                <ElButton
                  type="primary"
                  data-testid="start-game"
                  :data-case-id="item.case_id"
                  :loading="game.busy"
                >
                  开始新的一局
                </ElButton>
              </template>
            </ElPopconfirm>
            <ElButton
              v-else
              type="primary"
              data-testid="start-game"
              :data-case-id="item.case_id"
              :loading="game.busy"
              @click="game.start(item)"
            >
              开始游戏
            </ElButton>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
/* The live 3D room shows through: a dark left-to-right scrim instead of a full card. */
.lobby-scrim {
  position: fixed;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--tm-ink) 82%, transparent) 0%,
    transparent 55%
  );
}
.stage-lobby.live {
  justify-content: center;
}
.stage-lobby.live .lobby-card {
  background: color-mix(in srgb, var(--tm-surface) 90%, transparent);
  border-left: 3px solid var(--tm-amber);
}
/* Dock bottom-left so the cover's lit upper-right archive window stays unobstructed. */
.stage-lobby {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: flex-start;
  padding-top: 24px;
}
.lobby-card {
  box-sizing: border-box;
  width: 100%;
  max-width: 560px;
  padding: 20px 24px;
}
.lobby-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 14px;
}
.lobby-title {
  margin: 4px 0 0;
  font-size: clamp(1.4rem, 2.6vw, 1.85rem);
}
.case-list {
  display: grid;
  gap: 12px;
}
.case-card {
  padding: 14px 16px;
  border: 1px solid var(--tm-border);
  border-radius: 6px;
  background: color-mix(in srgb, var(--tm-ink) 55%, var(--tm-surface));
  cursor: pointer;
  transition:
    border-color var(--tm-motion-duration),
    box-shadow var(--tm-motion-duration);
}
.case-card.selected {
  border-color: var(--tm-amber);
}
.case-title {
  margin: 0 0 6px;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: clamp(1.15rem, 2.2vw, 1.4rem);
}
.synopsis {
  margin: 0 0 12px;
  color: var(--tm-text-muted);
  font-size: 0.92rem;
}
.lobby-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.lobby-actions .el-button + .el-button {
  margin-left: 0;
}
</style>
