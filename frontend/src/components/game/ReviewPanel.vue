<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton, ElCard, ElTable, ElTableColumn, ElTag } from 'element-plus'
import { endingArtFor } from '../../assets/stageManifest'
import { useGameStore } from '../../stores/game'

const game = useGameStore()
const review = computed(() => game.review!)
const categories = {
  CORRECT: { text: '正确', type: 'success', seal: '真相大白' },
  PARTIALLY_CORRECT: { text: '部分正确', type: 'warning', seal: '迷雾未散' },
  INCORRECT: { text: '错误', type: 'danger', seal: '误判结案' },
} as const
const verdict = computed(() => review.value.accusation.verdict)
const endingArt = computed(() => endingArtFor(game.view?.session.case_id, verdict.value.category))
const artFailed = ref(false)
watch(endingArt, () => {
  artFailed.value = false
})
const truthSteps = computed(
  () =>
    (review.value.truth as { ordered_process_step_ids?: string[] }).ordered_process_step_ids ?? [],
)
</script>

<template>
  <ElCard header="结案复盘">
    <div data-testid="review-panel">
      <figure v-if="endingArt && !artFailed" class="ending-banner">
        <img :src="endingArt" alt="" decoding="async" @error="artFailed = true" />
      </figure>
      <div class="verdict-header tm-panel">
        <span class="verdict-seal" :data-category="verdict.category">
          {{ categories[verdict.category].seal }}
        </span>
        <h2 class="verdict-score-line">
          <ElTag :type="categories[verdict.category].type" size="large">
            <span data-testid="verdict-category">{{ categories[verdict.category].text }}</span>
          </ElTag>
          <span data-testid="verdict-score">{{ verdict.score }}</span>
          <span class="divider">/</span>
          {{ verdict.max_score }}
        </h2>
      </div>
      <p class="explanation">{{ verdict.fixed_explanation }}</p>
      <ElTable :data="verdict.criteria" size="small">
        <ElTableColumn prop="label" label="评分项" width="120" />
        <ElTableColumn label="得分" width="120">
          <template #default="{ row }">{{ row.score }} / {{ row.max_score }}</template>
        </ElTableColumn>
        <ElTableColumn label="依据">
          <template #default="{ row }">
            {{ row.explanation }}
            <span v-if="row.missing_evidence_ids.length" class="missing">
              缺失证据：{{ row.missing_evidence_ids.join('、') }}
            </span>
          </template>
        </ElTableColumn>
      </ElTable>
      <h3>案情真相</h3>
      <p>{{ review.truth.explanation }}</p>
      <h3>真相步骤与玩家关联的证据</h3>
      <ol class="truth-steps">
        <li v-for="step in truthSteps" :key="step">
          {{ review.truth.labels[step] ?? step }}
          <span class="linked">
            玩家关联证据：
            {{
              review.accusation.content.step_evidence_links
                .filter((link) => link.step_id === step)
                .map((link) => link.evidence_id)
                .join('、') || '（未关联）'
            }}
          </span>
          <span
            v-for="criterion in verdict.criteria.filter((item) => item.criterion_id === step)"
            :key="criterion.criterion_id"
            class="missing"
          >
            <template v-if="criterion.missing_evidence_ids.length">
              缺失证据：{{ criterion.missing_evidence_ids.join('、') }}
            </template>
          </span>
        </li>
      </ol>
      <h3 v-if="review.missed_evidence.length">遗漏的证据（复盘展示，不补入背包）</h3>
      <ul>
        <li v-for="item in review.missed_evidence" :key="item.evidence_id">
          {{ item.evidence_id }} · {{ item.name }}：{{ item.content }}
        </li>
      </ul>
      <ElButton
        v-if="game.view?.session.phase === 'REVIEW'"
        type="primary"
        data-testid="finish-review"
        :disabled="game.busy"
        @click="game.finish()"
      >
        结束复盘
      </ElButton>
    </div>
  </ElCard>
</template>

<style scoped>
.ending-banner {
  margin: 0 0 12px;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid var(--tm-border);
  aspect-ratio: 16 / 9;
  max-height: 360px;
  width: 100%;
}
.ending-banner img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
  object-position: 60% 50%;
}
.verdict-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 16px;
  margin-bottom: 12px;
}
.verdict-seal {
  display: inline-block;
  padding: 4px 12px;
  border-radius: 4px;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-weight: 700;
  letter-spacing: 0.12em;
}
.verdict-seal[data-category='CORRECT'] {
  background: var(--tm-amber);
  color: var(--tm-ink);
}
.verdict-seal[data-category='PARTIALLY_CORRECT'] {
  background: var(--tm-surface);
  border: 2px solid var(--tm-amber);
  color: var(--tm-amber);
}
.verdict-seal[data-category='INCORRECT'] {
  background: var(--tm-crimson-solid);
  color: var(--tm-paper);
}
.verdict-score-line {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
}
.explanation {
  color: var(--tm-text-muted);
}
.missing {
  color: var(--el-color-warning);
}
.truth-steps {
  display: grid;
  gap: 6px;
  padding-left: 20px;
}
.linked {
  color: var(--tm-text-muted);
}
</style>
