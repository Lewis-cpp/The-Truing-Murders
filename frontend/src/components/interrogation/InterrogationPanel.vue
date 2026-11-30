<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElAlert, ElButton, ElInput, ElTag } from 'element-plus'
import { poseFor, portraitFor, stateLabel } from '../../assets/stageManifest'
import { useTypewriter } from '../../composables/useTypewriter'
import { useGameStore } from '../../stores/game'

const game = useGameStore()
const question = ref('')
const testimonyId = ref('')
const contradictionEvidenceId = ref('')
const move = ref<'present' | 'contradict'>('present')
const actions = computed(() => game.view?.session.available_actions ?? [])
const active = computed(() => game.view?.npcs.find((npc) => npc.is_active) ?? null)
// Only the active NPC's recorded words can be cited; public case facts are not testimony.
const testimony = computed(() =>
  (game.view?.known_information ?? []).filter(
    (info) => info.source.kind === 'NPC' && info.source.id === active.value?.npc_id,
  ),
)
const PENDING_ROUNDS = ['PREPARING', 'GENERATING']
const typewriter = useTypewriter(
  () => game.conversations,
  () => game.freshRoundId,
)
// Why a round fell back to the fixed reply; shown next to it, never as an error of the player.
const FALLBACK_REASONS: Record<string, string> = {
  MODEL_TIMEOUT: '模型超时',
  MODEL_RATE_LIMITED: '模型限流',
  MODEL_UNAVAILABLE: '模型暂不可用',
  MODEL_OUTPUT_REJECTED: '生成内容未通过检查',
  CONTEXT_BUDGET_EXCEEDED: '超出本轮上下文预算',
  GENERATION_INTERRUPTED: '生成被中断',
  GENERATION_BUDGET_EXHAUSTED: '本局生成额度已用完',
}

function isPending(round: { generation_status: string }): boolean {
  return PENDING_ROUNDS.includes(round.generation_status)
}

const portrait = computed(() =>
  active.value ? portraitFor(active.value.npc_id, active.value.display_state) : null,
)
const portraitFailed = ref(false)
watch(portrait, () => {
  portraitFailed.value = false
})
const jolted = ref(false)
let joltTimer: ReturnType<typeof setTimeout> | null = null
watch(
  () => active.value?.display_state,
  (next, prev) => {
    if (!prev || !next || next === prev) return
    if (poseFor(next) === 'shaken' || next === 'EVADING') {
      jolted.value = true
      if (joltTimer) clearTimeout(joltTimer)
      joltTimer = setTimeout(() => {
        jolted.value = false
        joltTimer = null
      }, 320)
    }
  },
)
onBeforeUnmount(() => {
  if (joltTimer) clearTimeout(joltTimer)
})
const broken = computed(() =>
  ['PARTIAL_CONFESSION', 'CONFESSION'].includes(active.value?.display_state ?? ''),
)
// The model is still writing a reply this page waits for.
const thinking = computed(() =>
  game.conversations.some((round) => isPending(round) && !isExpired(round)),
)

// Expired and no longer polled: the page has stopped waiting for this round.
function isExpired(round: {
  conversation_id: string
  generation_status: string
  deadline_exceeded: boolean
}): boolean {
  return isPending(round) && round.deadline_exceeded && game.pollingId !== round.conversation_id
}

// The newest fallback of this person; older ones stay in the transcript as history.
const fallbackRound = computed(() => {
  const rounds = game.conversations.filter(
    (round) =>
      round.generation_status === 'FALLBACK' && round.fallback_reason !== 'GENERATION_DISABLED',
  )
  return rounds.at(-1) ?? null
})

async function ask() {
  if (!active.value || !question.value.trim()) return
  await game.chat(active.value.npc_id, question.value)
  if (!game.error) question.value = ''
}

function contradict() {
  if (!active.value || !testimonyId.value || !contradictionEvidenceId.value) return
  return game.contradict(active.value.npc_id, testimonyId.value, contradictionEvidenceId.value)
}
</script>

<template>
  <div v-if="active" data-testid="interrogation-panel" class="interrogation">
    <!-- Left: the person. On narrow screens it folds into a name strip above the talk. -->
    <aside
      class="person"
      :data-pose="poseFor(active.display_state)"
      :data-state="active.display_state"
      :aria-label="`审讯对象 ${active.name}`"
    >
      <div class="portrait" :class="{ thinking, jolted }" aria-hidden="true">
        <img
          v-if="portrait && !portraitFailed"
          :src="portrait"
          alt=""
          decoding="async"
          @error="portraitFailed = true"
        />
        <span v-else class="stand-in">{{ active.name.slice(0, 1) }}</span>
      </div>
      <div class="nameplate tm-panel">
        <h2 class="name">{{ active.name }}</h2>
        <span class="identity">{{ active.public_identity }}</span>
        <ElTag size="small">{{ stateLabel(active.display_state) }}</ElTag>
        <span v-if="broken" class="broken">已突破</span>
        <span v-if="thinking" class="thinking-note">对方正在思索…</span>
      </div>
    </aside>

    <section class="talk tm-panel">
      <ElAlert
        v-if="game.view?.session.generation_available === false"
        type="info"
        title="本局生成额度已用完，已切换为固定回复；调查与指控不受影响。"
        :closable="false"
        show-icon
      />
      <blockquote class="statement">{{ active.name }}：{{ active.fixed_statement }}</blockquote>
      <div data-testid="conversation-log" class="log">
        <article v-for="round in game.conversations" :key="round.conversation_id" class="round">
          <p
            v-for="message in round.messages"
            :key="message.message_id"
            :class="message.speaker === 'PLAYER' ? 'player' : 'npc-line'"
          >
            <template v-if="message.speaker === 'PLAYER'">你：{{ message.content }}</template>
            <template v-else-if="message.message_id === typewriter.typingId.value">
              <!-- Screen readers get the whole line once; the typing is for the eye only. -->
              <span class="sr-only">{{ active.name }}：{{ message.content }}</span>
              <span aria-hidden="true" class="typing" @click="typewriter.skip()">
                {{ active.name }}：{{ typewriter.text(message) }}
              </span>
            </template>
            <template v-else>{{ active.name }}：{{ message.content }}</template>
            <span
              v-if="message.speaker !== 'PLAYER'"
              class="origin-badge"
              :data-origin="message.origin"
            >
              {{ message.origin === 'LLM' ? 'AI 演绎' : '固定回复' }}
            </span>
          </p>
          <p v-if="isExpired(round)" data-testid="reply-expired" class="pending">
            回复未能按时生成，可以继续提问
            <ElButton
              data-testid="check-reply"
              size="small"
              link
              @click="game.checkRound(round.conversation_id)"
            >
              检查结果
            </ElButton>
          </p>
          <p v-else-if="isPending(round)" class="pending">回复准备中</p>
        </article>
      </div>
      <template v-if="fallbackRound">
        <ElAlert
          data-testid="fallback-notice"
          type="warning"
          :title="`已使用固定回复（${FALLBACK_REASONS[fallbackRound.fallback_reason ?? ''] ?? '生成未成功'}）`"
          :closable="false"
          show-icon
        />
        <ElButton
          v-if="fallbackRound.can_retry_reply"
          data-testid="retry-reply"
          size="small"
          :disabled="game.busy"
          @click="game.retryReply(fallbackRound.conversation_id)"
        >
          重试生成
        </ElButton>
      </template>
      <ElAlert
        v-if="active.is_evading"
        type="warning"
        :title="`${active.name}在回避，暂时问不出什么。结束审讯后再来。`"
        :closable="false"
        show-icon
      />
      <div v-if="active.topics.length" class="row">
        <span>追问：</span>
        <ElButton
          v-for="topic in active.topics"
          :key="topic.topic_id"
          :data-testid="`topic-${topic.topic_id}`"
          size="small"
          :disabled="game.busy || !actions.includes('ASK_TOPIC')"
          @click="game.askTopic(active.npc_id, topic.topic_id)"
        >
          {{ topic.label }}{{ topic.asked ? '（已问）' : '' }}
        </ElButton>
      </div>
      <div class="row">
        <ElInput
          v-model="question"
          data-testid="chat-input"
          maxlength="2000"
          placeholder="向当前角色提问"
          @keyup.enter="ask"
        />
        <ElButton data-testid="chat-send" :disabled="game.busy || !question.trim()" @click="ask">
          提问
        </ElButton>
      </div>
      <!-- One move at a time: the evidence tray or the contradiction picker. -->
      <div class="moves" role="group" aria-label="出示或指证">
        <ElButton
          data-testid="move-present"
          size="small"
          :aria-pressed="move === 'present'"
          :type="move === 'present' ? 'warning' : undefined"
          @click="move = 'present'"
        >
          出示证物
        </ElButton>
        <ElButton
          data-testid="move-contradict"
          size="small"
          :aria-pressed="move === 'contradict'"
          :type="move === 'contradict' ? 'warning' : undefined"
          @click="move = 'contradict'"
        >
          指出矛盾
        </ElButton>
      </div>
      <div v-if="move === 'present'" class="tray">
        <p v-if="!game.view?.evidence.length" class="hint">还没有可出示的证物。</p>
        <ElButton
          v-for="item in game.view?.evidence"
          :key="item.evidence_id"
          type="warning"
          plain
          :data-testid="`present-${item.evidence_id}`"
          :disabled="game.busy || !actions.includes('PRESENT_EVIDENCE')"
          @click="game.present(active.npc_id, item.evidence_id)"
        >
          {{ item.evidence_id }} · {{ item.name }}
        </ElButton>
      </div>
      <div v-else class="picker">
        <fieldset>
          <legend>{{ active.name }}的证词</legend>
          <p v-if="!testimony.length" class="hint">还没有记录该角色的证词。</p>
          <label
            v-for="info in testimony"
            :key="info.information_ref.id"
            class="pick"
            :data-testid="`cite-testimony-${info.information_ref.id}`"
          >
            <input v-model="testimonyId" type="radio" :value="info.information_ref.id" />
            <span
              ><strong>{{ info.information_ref.id }}</strong> {{ info.content }}</span
            >
          </label>
        </fieldset>
        <fieldset>
          <legend>与之矛盾的证物</legend>
          <p v-if="!game.view?.evidence.length" class="hint">还没有证物。</p>
          <label
            v-for="item in game.view?.evidence"
            :key="item.evidence_id"
            class="pick"
            :data-testid="`cite-evidence-${item.evidence_id}`"
          >
            <input v-model="contradictionEvidenceId" type="radio" :value="item.evidence_id" />
            <span
              ><strong>{{ item.evidence_id }}</strong> {{ item.name }}</span
            >
          </label>
        </fieldset>
        <ElButton
          data-testid="submit-contradiction"
          type="warning"
          class="strike"
          :disabled="game.busy || !testimonyId || !contradictionEvidenceId"
          @click="contradict"
        >
          拍出矛盾
        </ElButton>
      </div>
      <p class="hint">
        出示无关材料或指错矛盾会让对方更戒备；接连这样做，对方会开始回避，直到你结束审讯。
      </p>
      <ElButton data-testid="leave-interrogation" :disabled="game.busy" @click="game.endTalk()">
        结束审讯
      </ElButton>
    </section>
  </div>
</template>

<style scoped>
.interrogation {
  display: grid;
  grid-template-columns: minmax(0, 36fr) minmax(0, 64fr);
  gap: 24px;
  align-items: start;
}
.person {
  /* The person stays in view while the transcript grows. */
  position: sticky;
  top: 16px;
  display: grid;
  gap: 12px;
  --tm-pose: var(--tm-border);
}
.person[data-pose='tense'] {
  --tm-pose: var(--tm-amber);
}
.person[data-pose='shaken'] {
  --tm-pose: var(--tm-crimson);
}
.portrait {
  position: relative;
  aspect-ratio: 3 / 4;
  /* Keeps the nameplate above the fold on a 16:10 projector. */
  max-height: 60vh;
  display: grid;
  place-items: center;
  /* Feathers the bottom into the nameplate and softens side edges (no oval frame). */
  -webkit-mask-image:
    linear-gradient(to bottom, #000 0%, #000 72%, transparent 100%),
    linear-gradient(to right, transparent 0%, #000 10%, #000 90%, transparent 100%);
  -webkit-mask-composite: source-in;
  mask-image:
    linear-gradient(to bottom, #000 0%, #000 72%, transparent 100%),
    linear-gradient(to right, transparent 0%, #000 10%, #000 90%, transparent 100%);
  mask-composite: intersect;
  background: radial-gradient(
    ellipse 60% 50% at 50% 30%,
    color-mix(in srgb, var(--tm-pose) 35%, transparent),
    transparent 75%
  );
  transition: background var(--tm-motion-duration);
}
.portrait img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 12%;
  transition:
    filter var(--tm-motion-duration),
    opacity var(--tm-motion-duration);
}
.person[data-pose='tense'] .portrait img {
  filter: contrast(1.06) saturate(0.9);
}
.person[data-pose='shaken'] .portrait img {
  filter: contrast(1.12) brightness(0.92) saturate(0.86);
}
.portrait.jolted {
  animation: portrait-jolt calc(var(--tm-motion-duration) * 1.2) ease-out;
}
@keyframes portrait-jolt {
  0%,
  100% {
    transform: translateX(0);
  }
  25% {
    transform: translateX(-4px);
  }
  60% {
    transform: translateX(4px);
  }
}
.stand-in {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: clamp(4rem, 10vw, 9rem);
  color: var(--tm-paper);
  opacity: 0.35;
}
.person[data-state='EVADING'] .portrait {
  filter: brightness(0.6);
}
.person[data-state='EVADING'] .portrait::after {
  content: '';
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(
    135deg,
    color-mix(in srgb, var(--tm-amber) 18%, transparent) 0 6px,
    transparent 6px 22px
  );
}
.portrait.thinking {
  animation: breathe calc(var(--tm-motion-duration) * 12) ease-in-out infinite alternate;
}
@keyframes breathe {
  to {
    filter: brightness(1.25);
  }
}
.nameplate {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  border-color: var(--tm-pose);
}
.name {
  margin: 0;
  font-size: 1.25rem;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
}
.identity,
.thinking-note {
  color: var(--tm-text-muted);
  font-size: 0.85rem;
}
.thinking-note {
  flex-basis: 100%;
  font-style: italic;
}
.broken {
  padding: 0 8px;
  border-radius: 4px;
  font-size: 0.8rem;
  color: var(--tm-ink);
  background: var(--tm-amber);
}
.talk {
  display: grid;
  gap: 10px;
}
/* Narrow screens: no half-length portrait, a name strip with a small avatar instead. */
@media (max-width: 767px) {
  .interrogation {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .person {
    position: static;
    grid-template-columns: 48px minmax(0, 1fr);
    align-items: center;
  }
  .portrait {
    aspect-ratio: 1;
    border-radius: 50%;
    -webkit-mask-image: none;
    mask-image: none;
    border: 1px solid var(--tm-pose);
  }
  .portrait img {
    object-position: 50% 18%;
  }
  .stand-in {
    font-size: 1.5rem;
    opacity: 0.8;
  }
}
.log {
  display: grid;
  gap: 6px;
}
.round + .round {
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 6px;
}
.player {
  color: var(--tm-text-muted, #5f6672);
}
.pending {
  color: var(--tm-text-muted, #5f6672);
  font-style: italic;
}
.statement {
  margin: 0;
  padding: 8px 12px;
  background: var(--el-fill-color-light);
  border-left: 3px solid var(--tm-amber);
  border-radius: 4px;
}
.row {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.origin-badge {
  margin-left: 8px;
  padding: 0 6px;
  border: 1px solid var(--tm-border);
  border-radius: 4px;
  font-size: 0.75rem;
  color: var(--tm-text-muted);
  white-space: nowrap;
}
.origin-badge[data-origin='LLM'] {
  color: var(--tm-amber);
  border-color: var(--tm-amber);
}
.moves,
.tray {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
/* Flex gap spaces the buttons; Element Plus' sibling margin would double it. */
.moves .el-button + .el-button,
.tray .el-button + .el-button {
  margin-left: 0;
}
.picker {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;
}
.picker fieldset {
  display: grid;
  gap: 6px;
  align-content: start;
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--tm-border);
  border-radius: 4px;
}
.picker legend {
  padding: 0 4px;
  color: var(--tm-text-muted);
  font-size: 0.85rem;
}
.pick {
  display: flex;
  gap: 8px;
  align-items: baseline;
  padding: 4px 8px;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
}
.pick:has(input:checked) {
  border-color: var(--tm-amber);
}
.pick input {
  accent-color: var(--tm-amber);
}
.strike {
  grid-column: 1 / -1;
  justify-self: start;
}
@media (max-width: 767px) {
  .picker {
    grid-template-columns: minmax(0, 1fr);
  }
}
.typing {
  cursor: pointer;
}
.hint {
  color: var(--tm-text-muted, #5f6672);
  font-size: 12px;
  margin: 0;
}
@media (prefers-reduced-motion: reduce) {
  .portrait.thinking,
  .portrait.jolted {
    animation: none !important;
  }
}
</style>
