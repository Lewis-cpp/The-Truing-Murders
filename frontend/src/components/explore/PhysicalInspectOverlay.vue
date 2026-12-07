<script setup lang="ts">
// The six physical and paper props: the camera pushes in and the player checks each spot
// before the item goes into the file. Findings come from the investigation response.
import { ref } from 'vue'
import { ElButton } from 'element-plus'
import { useInspection } from '../../composables/useInspection'

const el = ref<HTMLElement | null>(null)
const { game, prop, action, stepsDone, findings, step, complete, close, keyboardInspect } =
  useInspection('physical', el)
</script>

<template>
  <div v-if="prop && action" class="inspect-backdrop" @click.self="close">
    <section
      ref="el"
      class="bench tm-panel"
      data-testid="inspect-overlay"
      :data-kind="prop.kind"
      role="dialog"
      aria-modal="true"
      :aria-label="prop.rig"
      tabindex="-1"
    >
      <header>
        <p class="eyebrow">现场勘验 · {{ prop.rig }}</p>
        <h2 class="title">{{ action.label }}</h2>
      </header>
      <ol v-if="!action.completed" class="spots">
        <li v-for="(label, i) in prop.steps" :key="label" :data-done="i < stepsDone || undefined">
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
      <footer class="foot">
        <p v-if="keyboardInspect && !action.completed" class="hint">按 E 检查下一处</p>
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
  place-items: end center;
  padding: 72px 16px 24px;
  background: radial-gradient(
    ellipse 40% 35% at 50% 40%,
    transparent,
    color-mix(in srgb, var(--tm-ink) 75%, transparent)
  );
}
.bench {
  box-sizing: border-box;
  width: min(560px, 100%);
  max-height: calc(100vh - 96px);
  overflow-y: auto;
  display: grid;
  gap: 10px;
  border-top: 3px solid var(--tm-amber);
}
header p,
.title {
  margin: 0;
}
.title {
  font-size: 1.15rem;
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
.card p {
  margin: 0 0 4px;
}
.card-head {
  color: var(--tm-amber);
}
.foot {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.foot .el-button + .el-button {
  margin-left: 0;
}
</style>
