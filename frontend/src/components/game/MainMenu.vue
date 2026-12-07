<script setup lang="ts">
import { computed } from 'vue'
import { ElButton, ElEmpty, ElPopconfirm } from 'element-plus'
import { detectiveMark } from '../../assets/stageManifest'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'
import type { CaseSummary } from '../../api/types'

const game = useGameStore()
const stage = useStageStore()
const cases = computed(() => [...game.cases].sort((a, b) => a.case_id.localeCompare(b.case_id)))
const savedOutsideCatalog = computed(() => game.view && !cases.value.some(isSavedCase))

function isSavedCase(item: CaseSummary) {
  const saved = game.view?.session
  return saved?.case_id === item.case_id && saved.case_version === item.case_version
}

function start(item: CaseSummary) {
  return game.view ? game.restart(item) : game.start(item)
}
</script>

<template>
  <section class="stage-lobby" aria-labelledby="game-title" data-testid="case-menu">
    <header class="masthead">
      <img :src="detectiveMark" width="70" height="70" alt="" />
      <div class="menu-actions">
        <ElButton data-testid="open-dossier-lobby" @click="stage.openLobby()">卷宗大厅</ElButton>
        <ElButton data-testid="open-settings" @click="stage.settingsOpen = true">音画设置</ElButton>
      </div>
    </header>
    <h1 id="game-title" class="wordmark">The Truing<br />Murders</h1>
    <section class="catalog" aria-labelledby="case-catalog-title">
      <h2 id="case-catalog-title">案件目录</h2>
      <ElButton
        v-if="savedOutsideCatalog"
        data-testid="continue-game"
        type="primary"
        @click="stage.enterCase()"
      >
        继续调查《{{ game.view?.session.title }}》
      </ElButton>
      <ElEmpty v-if="!cases.length && !game.error" description="尚无已发布案件。" />
      <ol class="case-list">
        <li
          v-for="(item, index) in cases"
          :key="`${item.case_id}-${item.case_version}`"
          class="case-card"
        >
          <span class="case-number">{{ String(index + 1).padStart(2, '0') }}</span>
          <div class="case-detail">
            <h3>{{ item.title }}</h3>
            <p>{{ item.synopsis }}</p>
            <ElButton
              v-if="isSavedCase(item)"
              data-testid="continue-game"
              type="primary"
              @click="stage.enterCase()"
            >
              继续调查
            </ElButton>
            <ElPopconfirm
              v-else-if="game.view || game.unsupported"
              title="新的一局会成为当前存档，旧存档仍会保留。确定开始？"
              confirm-button-text="开始"
              cancel-button-text="取消"
              @confirm="start(item)"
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
              @click="start(item)"
            >
              开始调查
            </ElButton>
          </div>
        </li>
        <li class="case-card upcoming">
          <span class="case-number">{{ String(cases.length + 1).padStart(2, '0') }}</span>
          <h3>敬请期待</h3>
        </li>
      </ol>
    </section>
  </section>
</template>

<style scoped>
.stage-lobby {
  display: grid;
  align-content: center;
  flex: 1;
  width: min(660px, 100%);
  margin-left: clamp(0px, 7vw, 100px);
  color: #f0e7d2;
}
.masthead {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid #aa956444;
  padding-bottom: 12px;
}
.masthead img {
  width: 66px;
  height: 66px;
  object-fit: contain;
}
.menu-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.menu-actions :deep(.el-button) {
  margin-left: 0;
}
.wordmark {
  margin: clamp(24px, 5vh, 48px) 0;
  font:
    600 clamp(2.45rem, 6.65vw, 5.75rem) / 0.95 Georgia,
    'Times New Roman',
    serif;
  letter-spacing: -0.035em;
  text-transform: uppercase;
  text-shadow: 0 3px 36px #06080b;
}
.catalog h2 {
  margin: 0 0 10px;
  font-size: 0.94rem;
  letter-spacing: 0.18em;
}
.case-list {
  display: grid;
  gap: 8px;
  padding: 0;
  margin: 0;
  list-style: none;
}
.case-card {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: clamp(12px, 2.7vw, 24px);
  align-items: start;
  padding: 16px 18px;
  background: #10151de8;
  border: 1px solid #aa956470;
  border-left: 2px solid #c8a05a;
}
.case-number {
  color: #c8a05a;
  font:
    600 1.1rem / 1.7 Georgia,
    serif;
  font-variant-numeric: tabular-nums;
}
.case-card h3 {
  margin: 0;
  font-size: 1.25rem;
}
.case-detail p {
  margin: 4px 0 12px;
  color: var(--tm-text-muted);
}
.case-card.upcoming {
  align-items: center;
  padding-block: 8px;
  border-color: #aa956444;
  color: var(--tm-text-muted);
}
.upcoming h3 {
  font-size: 0.95rem;
  font-weight: 400;
}
@media (max-width: 720px) {
  .stage-lobby {
    margin-left: 0;
  }
}
</style>
