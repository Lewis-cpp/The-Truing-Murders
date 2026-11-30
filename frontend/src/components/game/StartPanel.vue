<script setup lang="ts">
import { ElButton, ElEmpty, ElPopconfirm } from 'element-plus'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

const game = useGameStore()
const stage = useStageStore()
</script>

<template>
  <section class="stage-lobby" aria-label="开始调查">
    <div class="lobby-card tm-panel">
      <p class="eyebrow">选择案件</p>
      <ElEmpty v-if="!game.cases.length" description="尚无已发布案件，请先在后端导入案件。" />
      <div v-for="item in game.cases" :key="`${item.case_id}-${item.case_version}`" class="case">
        <h1 class="case-title">{{ item.title }}</h1>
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
              <ElButton type="primary" data-testid="start-game" :loading="game.busy">
                开始新的一局
              </ElButton>
            </template>
          </ElPopconfirm>
          <ElButton
            v-else
            type="primary"
            data-testid="start-game"
            :loading="game.busy"
            @click="game.start(item)"
          >
            开始游戏
          </ElButton>
          <ElButton data-testid="open-settings" @click="stage.settingsOpen = true">
            音画设置
          </ElButton>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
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
  max-width: 500px;
  padding: 20px 24px;
}
.case-title {
  margin: 6px 0 8px;
  font-size: clamp(1.6rem, 3vw, 2.2rem);
}
.synopsis {
  margin: 0 0 16px;
  color: var(--tm-text-muted);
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
