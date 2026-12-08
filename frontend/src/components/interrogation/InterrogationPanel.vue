<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElAlert, ElButton, ElTag } from 'element-plus'
import { isPendingRound, type EvidenceView } from '../../api/types'
import { portraitFor, stateLabel } from '../../assets/stageManifest'
import { useTypewriter } from '../../composables/useTypewriter'
import { pageCapacity, paginate } from '../../composables/advPaging'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'
import BacklogOverlay from './BacklogOverlay.vue'
import DossierRail from './DossierRail.vue'

/** 证物卡停留时长与立绘受击时长；玩家在这两段里不能误点选项。 */
const CARD_MS = 1160
const RECOIL_MS = 900
const AUTO_MS = 1700

const props = withDefaults(defineProps<{ live3d?: boolean }>(), { live3d: false })

const game = useGameStore()
const stage = useStageStore()

const active = computed(() => game.view?.npcs.find((npc) => npc.is_active) ?? null)
const actions = computed(() => game.view?.session.available_actions ?? [])
const canPresent = computed(() => actions.value.includes('PRESENT_EVIDENCE'))
const latest = computed(() => game.conversations.at(-1) ?? null)
const latestReply = computed(
  () => latest.value?.messages.filter((line) => line.speaker !== 'PLAYER').at(-1) ?? null,
)
const thinking = computed(() =>
  Boolean(
    latest.value &&
    isPendingRound(latest.value) &&
    (!latest.value.deadline_exceeded || game.pollingId === latest.value.conversation_id),
  ),
)
const typewriter = useTypewriter(
  () => game.conversations,
  () => game.freshRoundId,
)

// 剧本话题的答案后端只记作证词、不生成对话轮次；把它请上台，否则点话题后画面毫无反应。
const spoken = ref<{ id: string; speaker: string; text: string } | null>(null)

function npcTestimonies(): { id: string; speaker: string; text: string }[] {
  const npc = active.value
  if (!npc) return []
  return (game.view?.known_information ?? [])
    .filter((info) => info.source.kind === 'NPC' && info.source.id === npc.npc_id)
    .map((info) => ({ id: info.information_ref.id, speaker: npc.name, text: info.content }))
}

const railQuotes = computed(() => {
  const seen = new Set(stage.interviewQuotes.map((quote) => quote.text))
  const answers = npcTestimonies().filter((item) => !seen.has(item.text))
  return [...stage.interviewQuotes, ...answers.map((item) => ({ ...item, id: `know:${item.id}` }))]
})
const railTestimonies = computed(() => npcTestimonies())

async function ask(topicId: string) {
  const npc = active.value
  if (!npc || game.busy || thinking.value) return
  stopAuto()
  const before = new Set(
    (game.view?.known_information ?? []).map((info) => info.information_ref.id),
  )
  await game.askTopic(npc.npc_id, topicId)
  const fresh = npcTestimonies().find((item) => !before.has(item.id))
  if (fresh) {
    spoken.value = fresh
    page.value = 0
  }
}

// 新回复落台后，话题证词让位给对话；否则旧话题会一直压住新剧情。
watch(latestReply, (reply) => {
  if (reply) spoken.value = null
})

// 演给玩家看的那一句：话题证词 > 最新回复 > 开场陈述。
const fullText = computed(() => {
  if (spoken.value) return spoken.value.text
  if (latestReply.value) return latestReply.value.content
  return active.value?.fixed_statement ?? ''
})
const plateName = computed(() => active.value?.name ?? '')
const showingStatement = computed(() => !spoken.value && !latestReply.value)

const recorded = computed(() => new Set(stage.interviewQuotes.map((quote) => quote.id)))
const currentQuote = computed(() => {
  const npc = active.value
  // 话题答案后端已直接记入证词，不再重复提供“记入卷宗”。
  if (!npc || !fullText.value || spoken.value) return null
  const id = latestReply.value
    ? latestReply.value.message_id
    : `statement:${npc.npc_id}:${npc.fixed_statement}`
  return { id, speaker: npc.name, text: fullText.value }
})

const boxWidth = ref(0)
const capacity = computed(() => pageCapacity(boxWidth.value))
const pages = computed(() => paginate(fullText.value, capacity.value))
const page = ref(0)
watch(fullText, () => {
  page.value = 0
})

const shownText = computed(() => {
  const slice = pages.value[page.value] ?? ''
  if (spoken.value || !latestReply.value) return slice
  const typed = Array.from(typewriter.text(latestReply.value)).length
  const start = page.value * capacity.value
  const chars = Array.from(slice)
  return chars.slice(0, Math.max(0, typed - start)).join('')
})

const railOpen = ref(false)
const backlogOpen = ref(false)
const chromeHidden = ref(false)
const autoPlay = ref(false)

// 卷宗展开或窗口变化都会改文本框宽度：容量跟着重算，页码收拢回现存页，长台词才不会溢出框外。
function measure() {
  boxWidth.value = document.querySelector<HTMLElement>('[data-testid="adv-line"]')?.clientWidth ?? 0
}
watch([railOpen, chromeHidden], () => {
  measure()
  if (page.value > pages.value.length - 1) page.value = Math.max(0, pages.value.length - 1)
})

const card = ref<EvidenceView | null>(null)
const reaction = ref<'idle' | 'card' | 'recoil'>('idle')
let cardTimer: ReturnType<typeof setTimeout> | null = null
let recoilTimer: ReturnType<typeof setTimeout> | null = null
let autoTimer: ReturnType<typeof setInterval> | null = null

function clearSequence() {
  if (cardTimer) clearTimeout(cardTimer)
  if (recoilTimer) clearTimeout(recoilTimer)
  cardTimer = recoilTimer = null
}

function advance() {
  const reply = latestReply.value
  if (reply && typewriter.typingId.value === reply.message_id) {
    typewriter.skip()
    return
  }
  if (page.value < pages.value.length - 1) {
    page.value += 1
    return
  }
  if (autoPlay.value) stopAuto()
}

function turn(delta: number) {
  const next = page.value + delta
  if (next >= 0 && next < pages.value.length) page.value = next
}

function startAuto() {
  autoPlay.value = true
  if (!autoTimer) autoTimer = setInterval(advance, AUTO_MS)
}

function stopAuto() {
  autoPlay.value = false
  if (autoTimer) clearInterval(autoTimer)
  autoTimer = null
}

async function present(evidenceId: string) {
  const npc = active.value
  const item = game.view?.evidence.find((entry) => entry.evidence_id === evidenceId)
  if (!npc || !item || game.busy || !canPresent.value) return
  await game.present(npc.npc_id, evidenceId)
  if (game.error) return
  clearSequence()
  card.value = item
  reaction.value = 'card'
  cardTimer = setTimeout(() => {
    card.value = null
    reaction.value = 'recoil'
    railOpen.value = false
    recoilTimer = setTimeout(() => {
      reaction.value = 'idle'
      recoilTimer = null
    }, RECOIL_MS)
    cardTimer = null
  }, CARD_MS)
}

function onKey(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (event.key === 'Escape') {
    if (backlogOpen.value) backlogOpen.value = false
    else if (railOpen.value) railOpen.value = false
    return
  }
  if (backlogOpen.value) return
  // Enter/Space belong to the focused control (topic, present, leave); only the stage
  // itself advances the line.
  const control = (event.target as HTMLElement | null)?.closest?.(
    'button, a, input, textarea, select, [role="button"]',
  )
  if (control && (event.key === ' ' || event.key === 'Enter')) return
  if (event.key === ' ' || event.key === 'Enter') {
    event.preventDefault()
    advance()
  } else if (event.key === 'ArrowRight') {
    turn(1)
  } else if (event.key === 'ArrowLeft') {
    turn(-1)
  } else if (event.key === 'e' || event.key === 'E') {
    railOpen.value = !railOpen.value
  } else if (event.key === 'h' || event.key === 'H') {
    backlogOpen.value = true
  }
}

onMounted(() => {
  measure()
  window.addEventListener('keydown', onKey)
  window.addEventListener('resize', measure)
})

onBeforeUnmount(() => {
  clearSequence()
  stopAuto()
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('resize', measure)
})

const portrait = computed(() => {
  const npc = active.value
  return npc ? portraitFor(game.view?.session.case_id, npc.npc_id, npc.display_state) : null
})
// 立绘是装饰层：图坏了就整块收起，不留破图标，也不硬撑一个大字母。
const portraitFailed = ref(false)
watch(portrait, () => {
  portraitFailed.value = false
})
const showSprite = computed(() => !props.live3d && !!portrait.value && !portraitFailed.value)

/** 只给定性线索，不暴露信任度、压力值这类数字。 */
const EMOTION_CUES: Record<string, string> = {
  CALM: '语气平稳',
  DEFENSIVE: '言辞防备',
  NERVOUS: '神情紧绷',
  PRESSURED: '情绪动摇',
}
const emotionCue = computed(() => {
  const npc = active.value
  if (!npc || npc.emotion === npc.display_state) return null
  return EMOTION_CUES[npc.emotion] ?? null
})

const railPeople = computed(() =>
  (game.view?.npcs ?? []).map((npc) => ({
    id: npc.npc_id,
    name: npc.name,
    identity: npc.public_identity,
    displayState: npc.display_state,
  })),
)
</script>

<template>
  <section
    v-if="active"
    class="adv"
    :class="{ 'rail-open': railOpen, 'chrome-hidden': chromeHidden }"
    data-testid="interrogation-panel"
  >
    <button
      v-if="!chromeHidden"
      type="button"
      class="back"
      data-testid="leave-interrogation"
      :disabled="game.busy"
      @click.stop="game.endTalk()"
    >
      返回
    </button>

    <div
      v-if="showSprite"
      class="sprite"
      :class="{
        speaking: thinking || typewriter.typingId.value === latestReply?.message_id,
        jolt: reaction === 'recoil',
        dim: reaction === 'recoil',
      }"
      data-testid="sprite"
      :data-reaction="reaction"
      aria-hidden="true"
    >
      <img :src="portrait ?? ''" alt="" decoding="async" @error="portraitFailed = true" />
    </div>

    <div v-if="showSprite" class="spotlight" aria-hidden="true"></div>

    <div v-if="!chromeHidden && active.topics.length" class="topics" data-testid="topic-row">
      <button
        v-for="topic in active.topics"
        :key="topic.topic_id"
        type="button"
        class="topic"
        :class="{ done: topic.asked }"
        :data-testid="`topic-${topic.topic_id}`"
        :disabled="game.busy || thinking || !actions.includes('ASK_TOPIC')"
        @click="ask(topic.topic_id)"
      >
        {{ topic.label }}{{ topic.asked ? '（已问）' : '' }}
      </button>
    </div>

    <article
      class="box"
      :class="{ me: showingStatement }"
      data-testid="adv-box"
      tabindex="0"
      @click="advance"
    >
      <span class="plate">{{ plateName }}</span>
      <span class="state">
        态度 <b data-testid="suspect-display-state">{{ stateLabel(active.display_state) }}</b>
        <template v-if="emotionCue"> · {{ emotionCue }}</template>
        <template v-if="active.is_evading"> · 正在回避</template>
      </span>

      <div class="quick">
        <button
          type="button"
          data-testid="adv-auto"
          :class="{ on: autoPlay }"
          :aria-pressed="autoPlay"
          @click.stop="autoPlay ? stopAuto() : startAuto()"
        >
          自动
        </button>
        <button type="button" data-testid="backlog-open" @click.stop="backlogOpen = true">
          回看
        </button>
        <button
          v-if="currentQuote"
          type="button"
          :data-testid="showingStatement ? 'record-opening-quote' : 'record-dialogue-quote'"
          :aria-pressed="recorded.has(currentQuote.id)"
          @click.stop="stage.toggleInterviewQuote(currentQuote)"
        >
          {{ recorded.has(currentQuote.id) ? '已记入卷宗' : '记入卷宗' }}
        </button>
        <button type="button" data-testid="adv-hide-ui" @click.stop="chromeHidden = !chromeHidden">
          {{ chromeHidden ? '显示 UI' : '隐藏 UI' }}
        </button>
      </div>

      <p class="line" data-testid="adv-line" aria-live="polite">
        <template v-if="reaction === 'card'">……</template>
        <template v-else-if="thinking">对方正在斟酌怎么回答……</template>
        <template v-else>{{ shownText }}</template>
      </p>

      <p class="hint">
        {{
          active.is_evading
            ? '对方在回避。可以结束审讯后再回来。'
            : '点击或按空格继续 · ← → 翻页 · E 卷宗 · H 回看'
        }}
      </p>
      <p class="pager" data-testid="adv-page">第 {{ page + 1 }} / {{ pages.length }} 页</p>
    </article>

    <DossierRail
      v-if="!chromeHidden"
      :open="railOpen"
      :evidence="game.view?.evidence ?? []"
      :presented-ids="active.presented_evidence_ids"
      :quotes="railQuotes"
      :timeline="game.view?.timeline.items ?? []"
      :people="railPeople"
      :busy="game.busy"
      :can-present="canPresent"
      @update:open="railOpen = $event"
      @present="present"
      @accuse="game.openAccusation()"
    />

    <div
      v-if="latest?.deadline_exceeded && isPendingRound(latest) && !thinking"
      class="notice"
      data-testid="reply-expired"
    >
      <ElAlert type="info" title="这次停顿得有点久。" :closable="false" show-icon>
        <ElButton
          link
          size="small"
          data-testid="check-reply"
          @click="game.checkRound(latest.conversation_id)"
        >
          检查结果
        </ElButton>
      </ElAlert>
    </div>

    <div
      v-if="
        latest?.generation_status === 'FALLBACK' && latest.fallback_reason !== 'GENERATION_DISABLED'
      "
      class="notice"
      data-testid="fallback-notice"
    >
      <ElAlert type="warning" title="对方暂时没有补充。" :closable="false" show-icon>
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
      </ElAlert>
    </div>

    <transition name="card-pop">
      <article v-if="card" class="float-card" data-testid="present-card">
        <header class="fc-head">
          <span class="tape">{{ card.kind === 'DIGITAL' ? '电子证物' : '证物' }}</span>
          <b class="fc-title">{{ card.name }}</b>
          <span class="fc-eid">{{ card.evidence_id }}</span>
        </header>
        <div class="fc-body">
          <div class="fc-plate">
            <svg viewBox="0 0 24 24" width="30" height="30" fill="none" aria-hidden="true">
              <rect
                x="3"
                y="4"
                width="18"
                height="12"
                rx="2"
                stroke="currentColor"
                stroke-width="1.6"
              />
              <path
                d="M7 9h6M7 12h10M9 20h6M12 16v4"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
              />
            </svg>
            <span>{{ card.evidence_id }}</span>
          </div>
          <p class="fc-copy">{{ card.content }}</p>
        </div>
        <footer class="fc-foot">出示给 {{ plateName }}</footer>
      </article>
    </transition>

    <ul class="sr-only" data-testid="npc-list">
      <li
        v-for="person in game.view?.npcs"
        :key="person.npc_id"
        :data-testid="`npc-${person.npc_id}`"
      >
        <span>{{ person.name }}</span>
        <ElTag size="small">{{ stateLabel(person.display_state) }}</ElTag>
      </li>
    </ul>

    <BacklogOverlay
      v-if="backlogOpen"
      :rounds="game.conversations"
      :npc-name="plateName"
      :testimonies="railTestimonies"
      @close="backlogOpen = false"
    />
  </section>
</template>

<style scoped>
.adv {
  position: fixed;
  inset: 0;
  /* 全屏 ADV 必须盖住探索 HUD：否则状态条会截住回看弹层的关闭按钮。 */
  z-index: 1500;
  background: color-mix(in srgb, var(--tm-ink) 72%, transparent);
  backdrop-filter: blur(2px);
  overflow: hidden;
}

.back {
  position: absolute;
  left: 24px;
  top: 20px;
  z-index: 8;
  height: 38px;
  padding: 0 18px;
  border: 1px solid var(--tm-crimson);
  border-radius: 6px;
  background: var(--tm-crimson-solid);
  color: var(--tm-paper);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.08em;
  cursor: pointer;
  transition:
    filter var(--tm-motion-duration),
    border-color var(--tm-motion-duration);
}
.back:hover:not(:disabled) {
  filter: brightness(1.12);
  border-color: var(--tm-paper);
}
.back:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ---------- 立绘：四边 mask 淡出，让深色画底融进场景 ---------- */
.sprite {
  position: absolute;
  left: 96px;
  top: 84px;
  width: 620px;
  height: 940px;
  pointer-events: none;
  z-index: 4;
}
.sprite img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 8%;
  mask-image:
    linear-gradient(to bottom, transparent 0, #000 9%, #000 54%, transparent 90%),
    linear-gradient(to right, transparent 0, #000 15%, #000 85%, transparent 100%);
  mask-composite: intersect;
  -webkit-mask-composite: source-in;
  transition:
    filter var(--tm-motion-duration),
    transform var(--tm-motion-duration);
}
.sprite.speaking img {
  filter: brightness(1.06) saturate(1.02);
}
.sprite.dim img {
  filter: brightness(0.68) saturate(0.8) contrast(1.08);
}
.sprite.jolt img {
  animation: jolt calc(var(--tm-motion-duration) * 1.45) ease-out;
}
@keyframes jolt {
  0%,
  100% {
    transform: translateX(0);
  }
  25% {
    transform: translateX(-7px);
  }
  60% {
    transform: translateX(6px);
  }
}
.spotlight {
  position: absolute;
  left: 150px;
  top: 840px;
  width: 520px;
  height: 120px;
  z-index: 3;
  pointer-events: none;
  background: radial-gradient(
    ellipse 60% 50% at 50% 50%,
    color-mix(in srgb, var(--tm-amber) 16%, transparent),
    transparent 72%
  );
  filter: blur(6px);
}

/* ---------- 追问选项 ---------- */
.topics {
  position: absolute;
  left: 760px;
  right: 104px;
  bottom: 306px;
  z-index: 6;
  display: flex;
  justify-content: center;
  gap: 12px;
  flex-wrap: wrap;
}
.rail-open .topics,
.rail-open .box {
  right: 520px;
}
.topic {
  background: color-mix(in srgb, var(--tm-cork) 90%, transparent);
  border: 1px solid var(--tm-border);
  border-radius: 7px;
  color: var(--tm-paper);
  font: inherit;
  font-size: 15px;
  padding: 11px 22px;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.42);
}
.topic:hover:not(:disabled) {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
}
.topic.done {
  color: var(--tm-text-muted);
  border-style: dashed;
}
.topic:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ---------- ADV 文本框 ---------- */
.box {
  position: absolute;
  left: 32px;
  right: 104px;
  bottom: 32px;
  height: 122px;
  z-index: 6;
  padding: 26px 30px 16px;
  border: 1px solid var(--tm-border);
  border-radius: 10px;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--tm-ink) 72%, transparent),
    color-mix(in srgb, var(--tm-ink) 94%, transparent) 30%,
    color-mix(in srgb, var(--tm-ink) 96%, transparent)
  );
  cursor: pointer;
}
.plate {
  position: absolute;
  left: 26px;
  top: -15px;
  padding: 5px 16px;
  border-radius: 5px;
  background: var(--tm-amber);
  color: var(--tm-ink);
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 15px;
  font-weight: 700;
}
.state {
  position: absolute;
  left: 150px;
  top: -11px;
  font-size: 12.5px;
  color: var(--tm-text-muted);
}
.state b {
  color: var(--tm-amber);
  font-weight: 600;
}
.quick {
  position: absolute;
  right: 22px;
  top: -13px;
  display: flex;
  gap: 6px;
  align-items: center;
}
.quick button {
  background: var(--tm-cork-elevated);
  border: 1px solid var(--tm-border);
  border-radius: 4px;
  color: var(--tm-text-muted);
  font: inherit;
  font-size: 12px;
  padding: 5px 11px;
  cursor: pointer;
}
.quick button:hover {
  color: var(--tm-amber);
  border-color: var(--tm-amber);
}
.quick button.on {
  color: var(--tm-amber);
  border-color: color-mix(in srgb, var(--tm-amber) 55%, transparent);
}
.line {
  margin: 0;
  max-width: 1520px;
  font-size: 19px;
  line-height: 1.72;
  color: var(--tm-paper);
  overflow-wrap: anywhere;
}
.hint {
  position: absolute;
  left: 30px;
  bottom: 18px;
  margin: 0;
  font-size: 12.5px;
  color: color-mix(in srgb, var(--tm-text-muted) 72%, transparent);
}
.pager {
  position: absolute;
  right: 30px;
  bottom: 18px;
  margin: 0;
  font-size: 12.5px;
  color: var(--tm-text-muted);
}
.notice {
  position: absolute;
  left: 32px;
  bottom: 246px;
  right: 520px;
  z-index: 7;
  max-width: 620px;
}

/* ---------- 出示证物的中央卡 ---------- */
.float-card {
  position: absolute;
  left: 50%;
  top: 260px;
  transform: translateX(-50%);
  z-index: 9;
  width: 560px;
  padding: 20px 22px;
  border: 1px solid var(--tm-parchment-edge);
  border-radius: 8px;
  background: var(--tm-parchment);
  color: var(--tm-ink);
  box-shadow: 0 22px 60px rgba(0, 0, 0, 0.6);
  display: grid;
  gap: 14px;
}
.fc-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.tape {
  padding: 3px 10px;
  border-radius: 3px;
  background: var(--tm-tape);
  color: var(--tm-ink);
  font-size: 11.5px;
  font-weight: 700;
}
.fc-title {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 20px;
  flex: 1;
}
.fc-eid {
  font-size: 12px;
  color: var(--tm-parchment-muted);
}
.fc-body {
  display: grid;
  grid-template-columns: 150px minmax(0, 1fr);
  gap: 14px;
}
.fc-plate {
  border: 2px solid var(--tm-parchment-edge);
  border-radius: 6px;
  background: var(--tm-ink);
  color: var(--tm-parchment);
  display: grid;
  place-items: center;
  gap: 6px;
  padding: 12px 8px;
}
.fc-plate span {
  color: var(--tm-amber);
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
}
.fc-copy {
  margin: 0;
  font-size: 14.5px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}
.fc-foot {
  border-top: 1px solid var(--tm-parchment-edge);
  padding-top: 12px;
  font-size: 12.5px;
  color: var(--tm-parchment-muted);
  font-family: 'Songti SC', 'Noto Serif SC', serif;
}
.card-pop-enter-active,
.card-pop-leave-active {
  transition:
    opacity var(--tm-motion-duration),
    transform var(--tm-motion-duration);
}
.card-pop-enter-from,
.card-pop-leave-to {
  opacity: 0;
  transform: translateX(-50%) scale(0.94);
}

/* 隐藏 UI：只留台词，其余让位给场景；恢复入口必须留在屏幕上 */
.chrome-hidden .topics,
.chrome-hidden .pager,
.chrome-hidden .hint {
  display: none;
}
.chrome-hidden .quick button:not([data-testid='adv-hide-ui']) {
  display: none;
}
.chrome-hidden .box {
  right: 104px;
  background: color-mix(in srgb, var(--tm-ink) 78%, transparent);
}

@media (max-width: 1439px) {
  .sprite {
    left: 48px;
    top: 104px;
    width: 460px;
    height: 700px;
  }
  .spotlight {
    left: 80px;
    top: 640px;
    width: 380px;
  }
  .topics {
    left: 520px;
    bottom: 300px;
  }
  .line {
    font-size: 17px;
  }
}
@media (max-width: 1099px) {
  .sprite,
  .spotlight {
    display: none;
  }
  .topics {
    left: 32px;
  }
  .rail-open .topics,
  .rail-open .box {
    right: 104px;
  }
}

/* 1366×768 这类矮屏：立绘再收一档，保证脸和文本框都完整落在首屏 */
@media (min-width: 1100px) and (max-height: 820px) {
  .sprite {
    top: 68px;
    width: 400px;
    height: 600px;
  }
  .spotlight {
    left: 70px;
    top: 560px;
    width: 340px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sprite.jolt img {
    animation: none;
  }
}
</style>
