<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElAlert, ElButton, ElInput, ElTag } from 'element-plus'
import { poseFor, portraitFor, stateLabel } from '../../assets/stageManifest'
import { useTypewriter } from '../../composables/useTypewriter'
import { useGameStore } from '../../stores/game'
import { isPendingRound } from '../../api/types'
import EvidencePanel from '../evidence/EvidencePanel.vue'

const game = useGameStore()
const question = ref('')
const testimonyId = ref('')
const contradictionEvidenceId = ref('')
const move = ref<'present' | 'contradict'>('present')
const logEl = ref<HTMLElement | null>(null)

function isNarrowViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(max-width: 959px)').matches
}

// Desktop starts with the Crimaster Clue Search Bar open alongside the terminal;
// narrow screens start folded into a collapsible tray so the transcript stays above the fold.
const cluesOpen = ref(!isNarrowViewport())

const actions = computed(() => game.view?.session.available_actions ?? [])
const active = computed(() => game.view?.npcs.find((npc) => npc.is_active) ?? null)
const canPresent = computed(() => actions.value.includes('PRESENT_EVIDENCE'))
const evidenceCount = computed(() => game.view?.evidence.length ?? 0)
const presentedSet = computed(() => new Set(active.value?.presented_evidence_ids ?? []))

// Only the active NPC's recorded words can be cited; public case facts are not testimony.
const testimony = computed(() =>
  (game.view?.known_information ?? []).filter(
    (info) => info.source.kind === 'NPC' && info.source.id === active.value?.npc_id,
  ),
)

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

// Qualitative cues only — never expose numeric trust, pressure, or progress scores.
const EMOTION_CUES: Record<string, string> = {
  CALM: '语气平稳',
  DEFENSIVE: '言辞防备',
  NERVOUS: '神情紧绷',
  PRESSURED: '情绪动摇',
}

function stateTagType(displayState: string): 'info' | 'warning' | 'danger' | 'success' {
  if (displayState === 'EVADING' || displayState === 'PRESSURED') return 'danger'
  if (displayState === 'DEFENSIVE' || displayState === 'NERVOUS') return 'warning'
  if (displayState === 'PARTIAL_CONFESSION' || displayState === 'CONFESSION') return 'success'
  return 'info'
}

const emotionCue = computed(() => {
  if (!active.value) return null
  if (active.value.emotion === active.value.display_state) return null
  return EMOTION_CUES[active.value.emotion] ?? null
})

function isPending(round: { generation_status: string }): boolean {
  return isPendingRound(round)
}

const portrait = computed(() =>
  active.value
    ? portraitFor(game.view?.session.case_id, active.value.npc_id, active.value.display_state)
    : null,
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

watch(
  () => game.conversations.length,
  () => {
    void nextTick(() => {
      if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight
    })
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

function onQuestionEnter(event: KeyboardEvent | Event) {
  if ('isComposing' in event && event.isComposing) return
  void ask()
}

function presentEvidence(evidenceId: string) {
  if (!active.value || game.busy || !canPresent.value) return
  return game.present(active.value.npc_id, evidenceId)
}

function onClueSelected(evidenceId: string) {
  if (move.value === 'contradict') {
    contradictionEvidenceId.value = evidenceId
  }
}

function contradict() {
  if (!active.value || !testimonyId.value || !contradictionEvidenceId.value) return
  return game.contradict(active.value.npc_id, testimonyId.value, contradictionEvidenceId.value)
}

function toggleClues() {
  cluesOpen.value = !cluesOpen.value
}
</script>

<template>
  <div
    v-if="active"
    data-testid="interrogation-panel"
    class="interrogation"
    :class="{ 'clues-collapsed': !cluesOpen }"
  >
    <!-- Left on desktop (>= 960px), collapsible bottom tray on narrow screens (< 960px) -->
    <section
      v-show="cluesOpen"
      id="interrogation-clue-pane"
      data-testid="interrogation-clue-pane"
      class="clue-pane tm-panel tm-cork-surface"
      aria-label="审讯线索搜索栏"
    >
      <header class="clue-pane-head">
        <div class="clue-pane-title">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="2" />
            <path
              d="M16 16L20.5 20.5"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
          <h3>线索比对与拍证</h3>
        </div>
        <button
          type="button"
          class="pane-collapse-btn"
          data-testid="collapse-clue-pane"
          aria-label="收起线索搜索栏"
          @click="cluesOpen = false"
        >
          <span>收起线索</span>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
            <path
              d="M15 6L9 12L15 18"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </header>

      <EvidencePanel
        presentable
        :active-npc-id="active.npc_id"
        :busy="game.busy"
        :can-present="canPresent"
        :presented-ids="active.presented_evidence_ids"
        @present="presentEvidence"
        @select="onClueSelected"
      />
    </section>

    <!-- Right on desktop (>= 960px), primary top panel on narrow screens -->
    <section class="talk tm-panel" aria-label="AI 审讯终端">
      <header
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

        <div class="nameplate">
          <div class="name-row">
            <h2 class="name">{{ active.name }}</h2>
            <span class="identity">{{ active.public_identity }}</span>
          </div>
          <div class="status-row">
            <ElTag
              size="small"
              :type="stateTagType(active.display_state)"
              data-testid="suspect-display-state"
            >
              {{ stateLabel(active.display_state) }}
            </ElTag>
            <span v-if="emotionCue" class="emotion-cue" data-testid="suspect-emotion-cue">
              {{ emotionCue }}
            </span>
            <span v-if="broken" class="broken">已突破</span>
            <span v-if="thinking" class="thinking-note">对方正在思索…</span>
          </div>
        </div>

        <button
          type="button"
          class="clue-toggle-btn"
          data-testid="toggle-clue-pane"
          :aria-expanded="cluesOpen"
          aria-controls="interrogation-clue-pane"
          @click="toggleClues"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
            <path
              d="M4 7h16M4 12h16M4 17h10"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
          <span>{{ cluesOpen ? '隐藏线索栏' : `展开线索栏 (${evidenceCount})` }}</span>
        </button>
      </header>

      <ElAlert
        v-if="game.view?.session.generation_available === false"
        type="info"
        title="本局生成额度已用完，已切换为固定回复；调查与指控不受影响。"
        :closable="false"
        show-icon
      />

      <blockquote v-if="active.fixed_statement" class="statement">
        <span class="statement-label">固定说法</span>
        <span>{{ active.name }}：{{ active.fixed_statement }}</span>
      </blockquote>

      <div ref="logEl" data-testid="conversation-log" class="log">
        <p v-if="!game.conversations.length" class="log-empty">
          选择下方追问话题、输入问题，或从左侧线索搜索栏出示证物。
        </p>
        <article
          v-for="round in game.conversations"
          :key="round.conversation_id"
          class="round"
          :class="{ 'is-presentation': round.interaction_type === 'EVIDENCE_PRESENTATION' }"
        >
          <span v-if="round.interaction_type === 'EVIDENCE_PRESENTATION'" class="round-kind-badge">
            证物比对
          </span>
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

      <div v-if="active.topics.length" class="row topics-row">
        <span class="row-label">追问：</span>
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

      <!-- One move at a time: quick evidence presentation or contradiction picker. -->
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
          :type="move === 'contradict' ? 'danger' : undefined"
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
          size="small"
          :class="{ 'is-presented-chip': presentedSet.has(item.evidence_id) }"
          :data-testid="`present-${item.evidence_id}`"
          :disabled="game.busy || !canPresent"
          @click="presentEvidence(item.evidence_id)"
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
            <span>
              <strong>{{ info.information_ref.id }}</strong> {{ info.content }}
            </span>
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
            <span>
              <strong>{{ item.evidence_id }}</strong> {{ item.name }}
            </span>
          </label>
        </fieldset>
        <ElButton
          data-testid="submit-contradiction"
          type="danger"
          class="strike"
          :disabled="game.busy || !testimonyId || !contradictionEvidenceId"
          @click="contradict"
        >
          拍出矛盾
        </ElButton>
      </div>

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
          class="send-btn"
          :disabled="game.busy || !question.trim()"
          @click="ask"
        >
          提问
        </ElButton>
      </div>

      <footer class="terminal-foot">
        <p class="hint">
          出示无关材料或指错矛盾会让对方更戒备；接连这样做，对方会开始回避，直到你结束审讯。
        </p>
        <ElButton
          data-testid="leave-interrogation"
          class="leave-btn"
          :disabled="game.busy"
          @click="game.endTalk()"
        >
          结束审讯
        </ElButton>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.interrogation {
  display: grid;
  grid-template-columns: minmax(0, 56fr) minmax(0, 44fr);
  gap: 20px;
  align-items: start;
  min-width: 0;
}

.interrogation.clues-collapsed {
  grid-template-columns: minmax(0, 1fr);
  max-width: 820px;
  margin: 0 auto;
}

/* ---------- Left column: Crimaster Clue Search Bar pane ---------- */
.clue-pane {
  background-color: var(--tm-cork);
  border-color: var(--tm-border);
  display: grid;
  gap: 12px;
  min-width: 0;
}

.clue-pane-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--tm-border);
}

.clue-pane-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--tm-amber);
}

.clue-pane-title h3 {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.05rem;
  color: var(--tm-paper);
}

.pane-collapse-btn,
.clue-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 6px 12px;
  border-radius: 4px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  font: inherit;
  font-size: 0.84rem;
  cursor: pointer;
  white-space: nowrap;
  transition:
    border-color var(--tm-motion-duration),
    transform var(--tm-motion-duration);
}

.pane-collapse-btn:hover,
.clue-toggle-btn:hover {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
}

/* ---------- Right column: AI Interrogation Terminal ---------- */
.talk {
  display: grid;
  gap: 12px;
  min-width: 0;
}

.person {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid var(--tm-pose);
  background: radial-gradient(
    ellipse 85% 90% at 14% 40%,
    color-mix(in srgb, var(--tm-pose) 12%, var(--tm-cork-elevated)),
    var(--tm-cork-elevated) 75%
  );
  --tm-pose: var(--tm-border);
  transition: border-color var(--tm-motion-duration);
}

.person[data-pose='tense'] {
  --tm-pose: var(--tm-amber);
}

.person[data-pose='shaken'] {
  --tm-pose: var(--tm-crimson);
}

.portrait {
  position: relative;
  width: 76px;
  height: 88px;
  border-radius: 5px;
  overflow: hidden;
  border: 1px solid var(--tm-pose);
  background: var(--tm-ink);
  display: grid;
  place-items: center;
  flex-shrink: 0;
  transition:
    border-color var(--tm-motion-duration),
    opacity var(--tm-motion-duration);
}

.portrait img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 14%;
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
  font-size: 2rem;
  color: var(--tm-paper);
  opacity: 0.72;
}

.person[data-state='EVADING'] .portrait {
  filter: brightness(0.65);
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
  display: grid;
  gap: 6px;
  min-width: 0;
}

.name-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
}

.name {
  margin: 0;
  font-size: 1.2rem;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  color: var(--tm-paper);
}

.identity,
.thinking-note {
  color: var(--tm-text-muted);
  font-size: 0.84rem;
}

.status-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.emotion-cue {
  padding: 1px 7px;
  border-radius: 4px;
  border: 1px solid var(--tm-border);
  background: var(--tm-surface);
  color: var(--tm-text-muted);
  font-size: 0.76rem;
}

.thinking-note {
  font-style: italic;
}

.broken {
  padding: 1px 8px;
  border-radius: 4px;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--tm-ink);
  background: var(--tm-amber);
}

.statement {
  margin: 0;
  padding: 9px 12px;
  background: var(--tm-cork-elevated);
  border-left: 3px solid var(--tm-amber);
  border-radius: 4px;
  display: grid;
  gap: 4px;
  font-size: 0.92rem;
  color: var(--tm-paper);
}

.statement-label {
  font-size: 0.74rem;
  letter-spacing: 0.08em;
  color: var(--tm-amber);
  font-weight: 600;
}

.log {
  display: grid;
  gap: 10px;
  max-height: 360px;
  overflow-y: auto;
  padding: 8px 4px;
  scrollbar-width: thin;
}

.log-empty {
  margin: 0;
  padding: 14px 10px;
  text-align: center;
  font-size: 0.86rem;
  color: var(--tm-text-muted);
  border: 1px dashed var(--tm-border);
  border-radius: 5px;
}

.round {
  display: grid;
  gap: 6px;
}

.round + .round {
  border-top: 1px solid var(--tm-border);
  padding-top: 10px;
}

.round.is-presentation {
  padding-left: 10px;
  border-left: 2px solid var(--tm-crimson);
}

.round-kind-badge {
  justify-self: start;
  padding: 1px 7px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--tm-crimson-solid) 12%, var(--tm-surface));
  border: 1px solid var(--tm-crimson-text);
  color: var(--tm-crimson-text);
  font-size: 0.72rem;
  font-weight: 600;
}

.player,
.npc-line {
  margin: 0;
  padding: 8px 12px;
  border-radius: 6px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.player {
  justify-self: end;
  max-width: 90%;
  background: var(--tm-cork-elevated);
  border: 1px solid var(--tm-border);
  color: var(--tm-paper);
}

.npc-line {
  justify-self: start;
  max-width: 94%;
  background: var(--tm-cork);
  border: 1px solid var(--tm-border);
  color: var(--tm-paper);
}

.pending {
  margin: 0;
  color: var(--tm-text-muted);
  font-style: italic;
  font-size: 0.86rem;
}

.origin-badge {
  margin-left: 8px;
  padding: 1px 6px;
  border: 1px solid var(--tm-border);
  border-radius: 4px;
  font-size: 0.74rem;
  color: var(--tm-text-muted);
  white-space: nowrap;
}

.origin-badge[data-origin='LLM'] {
  color: var(--tm-amber);
  border-color: var(--tm-amber);
}

.row {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}

.row-label {
  font-size: 0.84rem;
  color: var(--tm-text-muted);
}

.moves,
.tray {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

/* Flex gap spaces the buttons; Element Plus' sibling margin would double it. */
.moves .el-button + .el-button,
.tray .el-button + .el-button,
.topics-row .el-button + .el-button {
  margin-left: 0;
}

.is-presented-chip {
  opacity: 0.75;
}

.picker {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
}

.picker fieldset {
  display: grid;
  gap: 6px;
  align-content: start;
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--tm-border);
  border-radius: 5px;
  background: var(--tm-cork);
}

.picker legend {
  padding: 0 4px;
  color: var(--tm-text-muted);
  font-size: 0.84rem;
}

.pick {
  display: flex;
  gap: 8px;
  align-items: baseline;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
}

.pick:has(input:checked) {
  border-color: var(--tm-amber);
  background: var(--tm-cork-elevated);
}

.pick input {
  accent-color: var(--tm-amber);
}

.strike {
  grid-column: 1 / -1;
  justify-self: start;
  min-height: 44px;
}

.composer {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: stretch;
}

.send-btn,
.leave-btn {
  min-height: 44px;
}

.terminal-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--tm-border);
}

.typing {
  cursor: pointer;
}

.hint {
  color: var(--tm-text-muted);
  font-size: 0.8rem;
  margin: 0;
  flex: 1 1 220px;
}

/* Narrow viewports (< 960px): stack terminal on top, collapsible clue tray underneath */
@media (max-width: 959px) {
  .interrogation {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }

  .talk {
    order: 1;
  }

  .clue-pane {
    order: 2;
  }
}

/* Mobile (< 768px): compact suspect header bar and single-column contradiction picker */
@media (max-width: 767px) {
  .person {
    grid-template-columns: 52px minmax(0, 1fr);
    gap: 10px;
  }

  .portrait {
    width: 52px;
    height: 52px;
    border-radius: 50%;
  }

  .stand-in {
    font-size: 1.4rem;
    opacity: 0.85;
  }

  .clue-toggle-btn {
    grid-column: 1 / -1;
    justify-content: center;
  }

  .picker {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (prefers-reduced-motion: reduce) {
  .portrait.thinking,
  .portrait.jolted {
    animation: none !important;
  }
}
</style>
