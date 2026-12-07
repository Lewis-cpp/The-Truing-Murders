<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton, ElInput } from 'element-plus'
import { isPendingRound } from '../../api/types'
import { portraitFor, stateLabel } from '../../assets/stageManifest'
import { useTypewriter } from '../../composables/useTypewriter'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

const game = useGameStore()
const stage = useStageStore()
const question = ref('')
const log = ref<HTMLElement | null>(null)
let followingLatest = true
const active = computed(() => game.view?.npcs.find((npc) => npc.is_active))
const typewriter = useTypewriter(
  () => game.conversations,
  () => game.freshRoundId,
)
const portrait = computed(() => {
  const npc = active.value
  return npc ? portraitFor(game.view?.session.case_id, npc.npc_id, npc.display_state) : null
})
const shownPortrait = ref<string | null>(null)

watch(
  [() => active.value?.npc_id, portrait],
  ([id, url], [previousId], onCleanup) => {
    if (id !== previousId || !url) {
      shownPortrait.value = url
      return
    }
    if (url === shownPortrait.value) return
    const image = new Image()
    image.onload = () => (shownPortrait.value = url)
    onCleanup(() => (image.onload = null))
    image.src = url
  },
  { immediate: true },
)

const openingQuote = ref<{ id: string; speaker: string; text: string } | null>(null)
watch(
  () => active.value?.npc_id,
  () => {
    const npc = active.value
    openingQuote.value = npc?.fixed_statement
      ? {
          id: `statement:${npc.npc_id}:${npc.fixed_statement}`,
          speaker: npc.name,
          text: npc.fixed_statement,
        }
      : null
    question.value = ''
    followingLatest = true
  },
  { immediate: true },
)
const recorded = computed(() => new Set(stage.interviewQuotes.map((quote) => quote.id)))
const latest = computed(() => game.conversations.at(-1))
const latestNpcLine = computed(() => latest.value?.messages.find((line) => line.speaker === 'NPC'))
const thinking = computed(() =>
  Boolean(
    latest.value &&
    isPendingRound(latest.value) &&
    (!latest.value.deadline_exceeded || game.pollingId === latest.value.conversation_id),
  ),
)

watch(
  [
    () => latest.value?.conversation_id,
    () => latest.value?.messages.length,
    () => latestNpcLine.value && typewriter.text(latestNpcLine.value),
  ],
  () => {
    if (log.value && followingLatest) log.value.scrollTop = log.value.scrollHeight
  },
  { flush: 'post' },
)

function trackTranscriptScroll() {
  const el = log.value
  if (el) followingLatest = el.scrollHeight - el.scrollTop - el.clientHeight < 32
}

async function ask() {
  const message = question.value.trim()
  if (!active.value || !message || game.busy || thinking.value) return
  followingLatest = true
  await game.chat(active.value.npc_id, message)
  if (!game.error && question.value.trim() === message) question.value = ''
}

function onQuestionEnter(event: KeyboardEvent) {
  if (!event.isComposing && event.keyCode !== 229) void ask()
}
</script>

<template>
  <section v-if="active" class="interrogation tm-panel" data-testid="interrogation-panel">
    <aside class="person" :data-state="active.display_state">
      <div class="portrait" :class="{ thinking }" aria-hidden="true">
        <img
          v-if="shownPortrait"
          :src="shownPortrait"
          alt=""
          decoding="async"
          @error="shownPortrait = null"
        />
        <span v-else class="stand-in">{{ active.name.slice(0, 1) }}</span>
      </div>
      <div class="person-heading">
        <h2>{{ active.name }}</h2>
        <p>{{ active.public_identity }}</p>
        <span class="state" data-testid="suspect-display-state">
          {{ stateLabel(active.display_state) }}
        </span>
      </div>
    </aside>

    <div class="dialogue" :aria-label="`与${active.name}对话`">
      <div
        ref="log"
        class="log"
        data-testid="conversation-log"
        aria-live="polite"
        @scroll="trackTranscriptScroll"
      >
        <article v-if="openingQuote" class="message npc-line">
          <strong>{{ openingQuote.speaker }}：</strong>
          <p>{{ openingQuote.text }}</p>
          <button
            type="button"
            class="bookmark"
            data-testid="record-opening-quote"
            :aria-pressed="recorded.has(openingQuote.id)"
            @click="stage.toggleInterviewQuote(openingQuote)"
          >
            {{ recorded.has(openingQuote.id) ? '已记入卷宗' : '记入卷宗' }}
          </button>
        </article>
        <article v-for="round in game.conversations" :key="round.conversation_id" class="round">
          <div
            v-for="message in round.messages"
            :key="message.message_id"
            class="message"
            :class="message.speaker === 'PLAYER' ? 'player' : 'npc-line'"
          >
            <strong>{{ message.speaker === 'PLAYER' ? '你' : active.name }}：</strong>
            <p v-if="message.message_id === typewriter.typingId.value">
              <span class="sr-only">{{ message.content }}</span>
              <span aria-hidden="true" class="typing" @click="typewriter.skip()">
                {{ typewriter.text(message) }}
              </span>
            </p>
            <p v-else>{{ message.content }}</p>
            <button
              v-if="message.speaker === 'NPC' && message.validity === 'VALID'"
              type="button"
              class="bookmark"
              data-testid="record-dialogue-quote"
              :aria-pressed="recorded.has(message.message_id)"
              @click="
                stage.toggleInterviewQuote({
                  id: message.message_id,
                  speaker: active.name,
                  text: message.content,
                })
              "
            >
              {{ recorded.has(message.message_id) ? '已记入卷宗' : '记入卷宗' }}
            </button>
          </div>
        </article>
        <p v-if="thinking" class="pending" role="status">对方正在斟酌怎么回答……</p>
      </div>

      <p
        v-if="latest?.deadline_exceeded && isPendingRound(latest) && !thinking"
        class="pending"
        data-testid="reply-expired"
      >
        这次停顿得有点久。
        <ElButton
          link
          size="small"
          data-testid="check-reply"
          @click="game.checkRound(latest.conversation_id)"
        >
          检查结果
        </ElButton>
      </p>
      <p
        v-if="
          latest?.generation_status === 'FALLBACK' &&
          latest.fallback_reason !== 'GENERATION_DISABLED'
        "
        class="pending"
        data-testid="fallback-notice"
      >
        对方暂时没有补充。
        <ElButton
          v-if="latest.can_retry_reply"
          link
          size="small"
          data-testid="retry-reply"
          :disabled="game.busy"
          @click="game.retryReply(latest.conversation_id)"
        >
          再问一次
        </ElButton>
      </p>
      <div class="composer">
        <ElInput
          v-model="question"
          data-testid="chat-input"
          maxlength="2000"
          placeholder="向当前角色提问"
          aria-label="向当前角色提问"
          @keyup.enter="onQuestionEnter"
        />
        <ElButton
          type="primary"
          data-testid="chat-send"
          :disabled="game.busy || thinking || !question.trim()"
          @click="ask"
        >
          提问
        </ElButton>
      </div>
      <footer>
        <p>
          {{
            active.is_evading
              ? '对方在回避。可以结束审讯后再回来。'
              : '可以追问对方刚才的话，也可以在问题里直接提到手头证物的名称或编号。'
          }}
        </p>
        <ElButton data-testid="leave-interrogation" :disabled="game.busy" @click="game.endTalk()">
          结束审讯
        </ElButton>
      </footer>
    </div>
  </section>
</template>

<style scoped>
.interrogation {
  width: min(940px, 100%);
  margin: 0 auto;
  display: grid;
  grid-template-columns: minmax(150px, 1fr) minmax(0, 2.4fr);
  overflow: hidden;
  border: 1px solid var(--tm-border);
  border-top: 2px solid var(--tm-amber);
  background: var(--tm-ink);
}
.person {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: clamp(16px, 3vw, 32px);
  background: radial-gradient(ellipse at 50% 20%, #533d28, transparent 72%);
  border-right: 1px solid var(--tm-border);
}
.portrait {
  display: grid;
  place-items: center;
  min-height: 100px;
  aspect-ratio: 3 / 4;
  color: var(--tm-amber);
}
.portrait img {
  display: block;
  width: 100%;
  max-height: 300px;
  object-fit: contain;
}
.stand-in {
  font:
    3rem Georgia,
    serif;
}
.person[data-state='EVADING'] .portrait {
  filter: brightness(0.78);
}
.thinking img {
  animation: breathe 2s ease-in-out infinite alternate;
}
@keyframes breathe {
  to {
    filter: brightness(1.15);
  }
}
.person-heading h2 {
  margin: 12px 0 4px;
  font:
    700 1.65rem Georgia,
    'Songti SC',
    serif;
}
.person-heading p,
footer p,
.pending {
  margin: 0;
  color: var(--tm-text-muted);
  font-size: 0.87rem;
  line-height: 1.55;
}
.state {
  display: inline-block;
  margin-top: 12px;
  color: var(--tm-amber);
  font-size: 0.86rem;
}
.dialogue {
  min-width: 0;
  padding: clamp(12px, 3vw, 26px);
  display: grid;
  gap: 12px;
}
.log {
  display: grid;
  align-content: start;
  gap: 14px;
  min-height: min(40vh, 300px);
  max-height: min(53vh, 520px);
  overflow: auto;
  padding-right: 8px;
  scrollbar-gutter: stable;
}
.round {
  display: grid;
  gap: 10px;
}
.message {
  width: fit-content;
  max-width: 94%;
  padding: 10px 12px;
  border: 1px solid var(--tm-border);
  background: var(--tm-surface);
}
.message.player {
  justify-self: end;
  background: color-mix(in srgb, var(--tm-amber) 11%, var(--tm-ink));
}
.message p {
  margin: 4px 0 0;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.message strong,
.bookmark {
  color: var(--tm-amber);
  font-size: 0.83rem;
}
.bookmark {
  margin-top: 6px;
  padding: 4px 0;
  background: transparent;
  border: 0;
  cursor: pointer;
  font-family: inherit;
}
.bookmark:hover {
  text-decoration: underline;
}
.bookmark[aria-pressed='true'] {
  color: var(--tm-text-muted);
}
.composer,
footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
@media (max-width: 650px) {
  .interrogation {
    grid-template-columns: 1fr;
  }
  .person {
    align-items: center;
    justify-content: flex-start;
    flex-direction: row;
    gap: 14px;
    border-right: 0;
    border-bottom: 1px solid var(--tm-border);
    padding: 12px;
  }
  .portrait {
    width: 64px;
    min-height: 0;
  }
  .person-heading h2 {
    margin-top: 0;
  }
  .log {
    min-height: 34vh;
  }
}
@media (prefers-reduced-motion: reduce) {
  .thinking img {
    animation: none;
  }
}
</style>
