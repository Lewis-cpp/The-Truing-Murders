<script setup lang="ts">
// The six device props: a terminal-style screen. Step labels are generic operations; the
// record shown at the end is the evidence returned by the investigation request.
import { ref } from 'vue'
import { ElButton } from 'element-plus'
import { useInspection } from '../../composables/useInspection'

const el = ref<HTMLElement | null>(null)
const { game, prop, action, stepsDone, findings, step, complete, close, keyboardInspect } =
  useInspection('device', el)
</script>

<template>
  <div v-if="prop && action" class="inspect-backdrop" @click.self="close">
    <section
      ref="el"
      class="device tm-panel"
      data-testid="inspect-overlay"
      :data-kind="prop.kind"
      role="dialog"
      aria-modal="true"
      :aria-label="prop.rig"
      tabindex="-1"
    >
      <header class="head">
        <p class="eyebrow">设备调取 · {{ prop.rig }}</p>
        <h2 class="title">{{ action.label }}</h2>
      </header>
      <div class="screen" aria-live="polite">
        <p class="line">&gt; 设备已唤醒，等待操作员指令_</p>
        <p v-for="(label, i) in prop.steps.slice(0, stepsDone)" :key="label" class="line">
          &gt; {{ label }} …… 完成 [{{ i + 1 }}/{{ prop.steps.length }}]
        </p>
        <p v-if="game.busy" class="line">&gt; 正在调取记录…</p>
        <article v-for="item in findings" :key="item.evidence_id" class="record">
          <p class="record-head">{{ item.evidence_id }} · {{ item.name }}</p>
          <p>{{ item.content }}</p>
          <p class="source">来源：{{ item.source.label }}</p>
        </article>
      </div>
      <div v-if="!action.completed" class="controls">
        <ElButton
          v-for="(label, i) in prop.steps"
          :key="label"
          :data-testid="`inspect-step-${i}`"
          :type="i === stepsDone ? 'primary' : undefined"
          :disabled="i !== stepsDone || game.busy"
          @click="step(i)"
        >
          {{ label }}
        </ElButton>
      </div>
      <footer class="foot">
        <p v-if="keyboardInspect && !action.completed" class="line">按 E 调取下一项记录</p>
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
        <ElButton size="small" data-testid="inspect-close" @click="close">
          收起 {{ keyboardInspect && action.completed ? '[E]' : '[Esc]' }}
        </ElButton>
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
  place-items: center end;
  padding: 72px 4vw 24px;
  background: linear-gradient(
    90deg,
    transparent 30%,
    color-mix(in srgb, var(--tm-ink) 70%, transparent)
  );
}
.device {
  box-sizing: border-box;
  width: min(520px, 100%);
  max-height: calc(100vh - 96px);
  overflow-y: auto;
  display: grid;
  gap: 12px;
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
  min-height: 140px;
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
.record p {
  margin: 0 0 4px;
}
.record-head {
  color: var(--tm-amber);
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
.foot {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
</style>
