<script setup lang="ts">
import type { ConversationView } from '../../api/types'

const props = defineProps<{
  rounds: ConversationView[]
  npcName: string
  /** 剧本话题的答案不生成对话轮次，但同样是“说过的话”，回看必须能翻到。 */
  testimonies?: { id: string; speaker: string; text: string }[]
}>()
const emit = defineEmits<{ close: [] }>()

function clock(iso: string): string {
  const stamp = new Date(iso)
  if (Number.isNaN(stamp.getTime())) return ''
  const hh = String(stamp.getHours()).padStart(2, '0')
  const mm = String(stamp.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function speakerOf(speaker: string): string {
  return speaker === 'PLAYER' ? '你' : props.npcName
}
</script>

<template>
  <div class="backdrop" data-testid="backlog" role="dialog" aria-modal="true" aria-label="审讯回看">
    <section class="sheet">
      <header>
        <h2>回看</h2>
        <span class="sub">{{ npcName }} · 共 {{ rounds.length }} 轮问答</span>
        <button
          type="button"
          class="icon-btn"
          data-testid="backlog-close"
          aria-label="关闭回看"
          @click="emit('close')"
        >
          ✕
        </button>
      </header>

      <div class="log" data-testid="conversation-log">
        <article v-for="round in rounds" :key="round.conversation_id" class="round">
          <p v-for="message in round.messages" :key="message.message_id" class="line">
            <time>{{ clock(message.created_at) }}</time>
            <span class="who" :class="{ me: message.speaker === 'PLAYER' }">
              {{ speakerOf(message.speaker) }}
            </span>
            <span class="text">{{ message.content }}</span>
          </p>
        </article>
        <p v-if="!rounds.length && !testimonies?.length" class="empty">这一场还没有问答记录。</p>
        <section v-if="testimonies?.length" class="testimony">
          <h3>本场记下的证词</h3>
          <p v-for="item in testimonies" :key="item.id" class="line">
            <span class="who">{{ item.speaker }}</span>
            <span class="text">{{ item.text }}</span>
          </p>
        </section>
      </div>

      <footer>
        <span><kbd>Esc</kbd> 返回审讯</span>
        <span class="tip">回看不会改变任何审讯状态，可放心翻阅</span>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 30;
  background: color-mix(in srgb, var(--tm-ink) 88%, transparent);
  backdrop-filter: blur(6px);
}
.sheet {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(1180px, 92vw);
  max-height: 88vh;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  background: var(--tm-surface);
  border: 1px solid var(--tm-border);
  border-radius: 12px;
  overflow: hidden;
}
header {
  display: flex;
  align-items: baseline;
  gap: 14px;
  padding: 20px 26px;
  border-bottom: 1px solid var(--tm-border);
}
header h2 {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 20px;
  font-weight: 600;
}
.sub {
  font-size: 12.5px;
  color: var(--tm-text-muted);
}
.icon-btn {
  margin-left: auto;
  width: 34px;
  height: 30px;
  background: transparent;
  border: 1px solid var(--tm-border);
  border-radius: 6px;
  color: var(--tm-text-muted);
  cursor: pointer;
  font: inherit;
}
.log {
  overflow-y: auto;
  scrollbar-width: thin;
  padding: 18px 26px;
  display: grid;
  gap: 14px;
  align-content: start;
  mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 46px), transparent 100%);
}
.round {
  display: grid;
  gap: 10px;
  padding-bottom: 14px;
  border-bottom: 1px dashed var(--tm-border);
}
.line {
  margin: 0;
  display: grid;
  grid-template-columns: 64px 72px minmax(0, 1fr);
  gap: 16px;
  align-items: baseline;
}
time {
  font-size: 12.5px;
  color: color-mix(in srgb, var(--tm-text-muted) 72%, transparent);
  font-variant-numeric: tabular-nums;
}
.who {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 14px;
  color: var(--tm-amber);
}
.who.me {
  color: var(--tm-paper);
}
.text {
  font-size: 15.5px;
  line-height: 1.8;
  color: var(--tm-paper);
  overflow-wrap: anywhere;
}
.empty {
  margin: 0;
  padding: 20px 0;
  text-align: center;
  font-size: 13px;
  color: var(--tm-text-muted);
}
.testimony {
  display: grid;
  gap: 10px;
  padding-top: 6px;
}
.testimony h3 {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 14px;
  font-weight: 600;
  color: var(--tm-amber);
}
.testimony .line {
  grid-template-columns: 72px minmax(0, 1fr);
}
footer {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 16px 26px;
  border-top: 1px solid var(--tm-border);
  font-size: 12.5px;
  color: var(--tm-text-muted);
}
.tip {
  margin-left: auto;
  color: color-mix(in srgb, var(--tm-text-muted) 72%, transparent);
}
kbd {
  background: var(--tm-cork-elevated);
  border: 1px solid var(--tm-border);
  border-radius: 4px;
  padding: 1px 7px;
  font-size: 11.5px;
  color: var(--tm-paper);
}
</style>
