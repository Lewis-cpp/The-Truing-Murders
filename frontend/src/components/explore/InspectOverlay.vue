<script setup lang="ts">
// One inspection shell for every prop kind: a bottom drawer whose skin changes
// between a device terminal and a physical bench. Steps are generic operations;
// the record shown at the end is the evidence returned by the backend.
import { ref } from 'vue'
import { ElButton } from 'element-plus'
import { useInspection } from '../../composables/useInspection'

const el = ref<HTMLElement | null>(null)
const { game, spec, action, stepsDone, findings, recordArchived, step, complete, close } =
  useInspection(el)
</script>

<template>
  <div v-if="spec && action" class="inspect-backdrop" @click.self="close">
    <section
      ref="el"
      class="inspect tm-panel"
      data-testid="inspect-overlay"
      :data-kind="spec.kind"
      role="dialog"
      aria-modal="true"
      :aria-label="spec.rig"
      tabindex="-1"
    >
      <header class="head">
        <p class="eyebrow">
          {{ spec.kind === 'device' ? '设备调取' : '现场勘验' }} · {{ spec.rig }}
        </p>
        <h2 class="title">{{ action.label }}</h2>
      </header>

      <template v-if="spec.kind === 'device'">
        <div class="screen" aria-live="polite">
          <p class="line">&gt; 设备已唤醒，等待操作员指令_</p>
          <p v-for="(label, i) in spec.steps.slice(0, stepsDone)" :key="label" class="line">
            &gt; {{ label }} …… 完成 [{{ i + 1 }}/{{ spec.steps.length }}]
          </p>
          <p v-if="game.busy" class="line">&gt; 正在调取记录…</p>
          <article v-for="item in findings" :key="item.evidence_id" class="record">
            <p class="record-head">{{ item.evidence_id }} · {{ item.name }}</p>
            <p>{{ item.content }}</p>
            <p class="source">来源：{{ item.source.label }}</p>
          </article>
          <p v-if="recordArchived" class="line">&gt; 记录已登记入卷，请在卷宗中查看。</p>
          <p v-else-if="action.completed && !findings.length" class="line">
            &gt; 勘查完成，结果已入卷。
          </p>
        </div>
        <div v-if="!action.completed" class="controls">
          <ElButton
            v-for="(label, i) in spec.steps"
            :key="label"
            :data-testid="`inspect-step-${i}`"
            :type="i === stepsDone ? 'primary' : undefined"
            :disabled="i !== stepsDone || game.busy"
            @click="step(i)"
          >
            {{ label }}
          </ElButton>
        </div>
      </template>

      <template v-else>
        <ol v-if="!action.completed" class="spots">
          <li v-for="(label, i) in spec.steps" :key="label" :data-done="i < stepsDone || undefined">
            <button
              type="button"
              class="spot"
              :data-testid="`inspect-step-${i}`"
              :aria-pressed="i < stepsDone"
              :disabled="i !== stepsDone || game.busy"
              @click="step(i)"
            >
              <span class="mark" aria-hidden="true">{{ i < stepsDone ? '✓' : i + 1 }}</span>
              {{ label }}
            </button>
          </li>
        </ol>
        <p v-if="game.busy" class="hint">正在登记入卷…</p>
        <article v-for="item in findings" :key="item.evidence_id" class="card">
          <p class="card-head">{{ item.evidence_id }} · {{ item.name }}</p>
          <p>{{ item.content }}</p>
          <p class="source">来源：{{ item.source.label }}</p>
        </article>
        <p v-if="recordArchived" class="hint">记录已登记入卷，请在卷宗中查看。</p>
        <p v-else-if="action.completed && !findings.length" class="hint">勘查完成，结果已入卷。</p>
      </template>

      <footer class="foot">
        <ElButton
          v-if="!action.completed"
          text
          size="small"
          data-testid="inspect-complete"
          :loading="game.busy"
          @click="complete"
        >
          直接完成勘验
        </ElButton>
        <ElButton size="small" data-testid="inspect-close" @click="close"> 收起 [Esc] </ElButton>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.inspect-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1650;
  display: grid;
  place-items: end center;
  padding: 72px 16px 24px;
  background: radial-gradient(
    ellipse 40% 35% at 50% 40%,
    transparent,
    color-mix(in srgb, var(--tm-ink) 75%, transparent)
  );
}
.inspect {
  box-sizing: border-box;
  width: min(560px, 100%);
  max-height: calc(100vh - 96px);
  overflow-y: auto;
  display: grid;
  gap: 10px;
  border-top: 3px solid var(--tm-amber);
}
.head p,
.title {
  margin: 0;
}
.title {
  font-size: 1.15rem;
}
.screen {
  min-height: 120px;
  padding: 12px;
  border-radius: 4px;
  font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace;
  font-size: 0.85rem;
  color: var(--tm-paper);
  background: var(--tm-ink);
  border: 1px solid var(--tm-border);
}
.line {
  margin: 0 0 4px;
  color: var(--tm-text-muted);
}
.record {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px dashed var(--tm-border);
  font-family: 'PingFang SC', 'Noto Sans SC', sans-serif;
}
.record p,
.card p {
  margin: 0 0 4px;
}
.record-head,
.card-head {
  color: var(--tm-amber);
}
.source {
  color: var(--tm-text-muted);
}
.controls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.controls .el-button + .el-button,
.foot .el-button + .el-button {
  margin-left: 0;
}
.spots {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}
.spot {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  font: inherit;
  text-align: left;
  color: var(--tm-paper);
  background: var(--tm-ink);
  border: 1px solid var(--tm-border);
  border-radius: 5px;
  cursor: pointer;
}
.spot:disabled {
  cursor: default;
  color: var(--tm-text-muted);
}
li[data-done] .spot {
  border-color: var(--tm-amber);
  color: var(--tm-paper);
}
.mark {
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid var(--tm-amber);
  color: var(--tm-amber);
  font-size: 0.8rem;
}
.card {
  padding: 10px 12px;
  border-radius: 4px;
  background: var(--tm-ink);
  border-left: 3px solid var(--tm-amber);
}
.hint {
  margin: 0;
  color: var(--tm-text-muted);
  font-size: 0.85rem;
}
.foot {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
</style>
