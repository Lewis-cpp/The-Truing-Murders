<script setup lang="ts">
import { computed } from 'vue'
import { portraitFor } from '../../assets/stageManifest'
import { useGameStore } from '../../stores/game'

const game = useGameStore()

const caseId = computed(() => game.view?.session.case_id ?? null)
const items = computed(() => game.view?.timeline.items ?? [])
const originLabel = computed(() => game.view?.timeline.origin_label ?? '')
const nodes = computed(
  () => new Map((game.view?.relationships.nodes ?? []).map((node) => [node.character_id, node])),
)
const npcs = computed(() => new Map((game.view?.npcs ?? []).map((npc) => [npc.npc_id, npc])))
const titles = computed(
  () => new Map(items.value.map((item) => [item.timeline_event_id, item.title])),
)

function nameFor(id: string) {
  return nodes.value.get(id)?.name ?? npcs.value.get(id)?.name ?? id
}

function avatarFor(id: string) {
  const npc = npcs.value.get(id)
  if (!npc) return null
  return portraitFor(caseId.value, id, npc.display_state)
}

function timeText(item: (typeof items.value)[number]) {
  return item.time_precision === 'UNKNOWN' ? `未知 · ${item.time_label}` : item.time_label
}

function stamp(item: (typeof items.value)[number]) {
  if (item.assertion_kind === 'TESTIMONY') return { text: '证词', tone: 'testimony' }
  if (item.assertion_kind === 'FACT' && item.credibility === 'VERIFIED')
    return { text: '已核验', tone: 'verified' }
  return { text: '存疑', tone: 'doubt' }
}

function conflicts(item: (typeof items.value)[number]) {
  return item.known_conflicts.flatMap((conflict) => {
    const title = titles.value.get(conflict.id)
    return title ? [title] : []
  })
}

function canCite(source: { kind: string; id: string | null }) {
  return (
    game.view?.session.phase === 'ACCUSATION' &&
    source.kind === 'EVIDENCE' &&
    source.id != null &&
    (game.view?.evidence ?? []).some((entry) => entry.evidence_id === source.id)
  )
}

function cite(source: { id: string | null }) {
  if (source.id) void game.citeEvidence(source.id)
}
</script>

<template>
  <section class="timeline-trace" aria-label="时间线">
    <header class="trace-head">
      <div>
        <p class="trace-eyebrow">时间线</p>
        <h3 class="trace-origin">{{ originLabel }}</h3>
      </div>
      <div class="trace-legend" aria-label="时间线图例">
        <span class="trace-stamp is-verified">已核验</span>
        <span class="trace-stamp is-testimony">证词</span>
        <span class="trace-stamp is-doubt">存疑</span>
        <span class="trace-legend-conflict">红线 · 矛盾</span>
      </div>
    </header>

    <ol v-if="items.length" class="trace-list" data-testid="timeline-list">
      <li
        v-for="(item, index) in items"
        :key="item.timeline_event_id"
        class="trace-event"
        :class="{
          'is-range': item.time_precision === 'RANGE',
          'is-unknown': item.time_precision === 'UNKNOWN',
          'has-conflict': item.known_conflicts.length > 0,
          'is-alt': index % 2 === 1,
        }"
        :data-testid="`timeline-${item.timeline_event_id}`"
        :data-timeline-event="item.timeline_event_id"
        :data-participants="item.participant_ids.join(',')"
        :data-conflict="item.known_conflicts.length ? '1' : undefined"
      >
        <div class="trace-time">
          <span>{{ timeText(item) }}</span>
        </div>

        <div class="trace-rail" aria-hidden="true">
          <span
            class="trace-dot"
            :class="{ 'is-conflict': item.known_conflicts.length > 0 }"
            data-thread-anchor
          />
        </div>

        <article class="trace-card">
          <span class="trace-pin" aria-hidden="true" />
          <span class="trace-stamp" :class="`is-${stamp(item).tone}`" aria-hidden="true">
            {{ stamp(item).text }}
          </span>

          <h4 class="trace-title">{{ item.title }}</h4>
          <p class="trace-description">{{ item.description }}</p>

          <div class="trace-meta">
            <span
              v-for="participant in item.participant_ids"
              :key="participant"
              class="trace-person"
            >
              <img v-if="avatarFor(participant)" :src="avatarFor(participant)!" alt="" />
              <span v-else class="trace-initial" aria-hidden="true">
                {{ nameFor(participant).slice(0, 1) }}
              </span>
              {{ nameFor(participant) }}
            </span>

            <span
              v-for="label in conflicts(item)"
              :key="label"
              class="trace-conflict"
              :title="`与「${label}」矛盾`"
            >
              与 {{ label }} 矛盾
            </span>

            <button
              v-if="canCite(item.source)"
              type="button"
              class="trace-cite"
              :data-testid="`cite-${item.source.id}`"
              :disabled="game.busy"
              @click="cite(item.source)"
            >
              引用 {{ item.source.label }}
            </button>
          </div>
        </article>
      </li>
    </ol>
    <p v-else class="trace-empty">还没有发现可确认的时间事件。</p>
  </section>
</template>

<style scoped>
.timeline-trace {
  position: relative;
  box-sizing: border-box;
  width: min(1020px, 100%);
  margin-inline: auto;
  padding: 16px 16px 18px;
  border: 1px solid var(--tm-border);
  border-radius: 10px;
  background:
    radial-gradient(
      ellipse at 16% 0%,
      color-mix(in srgb, var(--tm-amber) 14%, transparent),
      transparent 52%
    ),
    repeating-linear-gradient(
      0deg,
      transparent 0 3px,
      color-mix(in srgb, var(--tm-paper) 2.5%, transparent) 3px 4px
    ),
    var(--tm-ink);
  box-shadow:
    inset 0 0 90px rgb(0 0 0 / 55%),
    0 14px 34px rgb(0 0 0 / 28%);
}

.trace-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-end;
  gap: 8px 16px;
  margin-bottom: 8px;
}

.trace-eyebrow {
  margin: 0;
  color: var(--tm-amber);
  font-size: 0.75rem;
  letter-spacing: 0.12em;
}

.trace-origin {
  margin: 2px 0 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.05rem;
  color: var(--tm-paper);
}

.trace-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.trace-legend-conflict {
  color: var(--tm-crimson-text);
  font-size: 0.7rem;
}

.trace-list {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  position: relative;
}

.trace-list::before {
  content: '';
  position: absolute;
  left: 87px;
  top: 6px;
  bottom: 6px;
  width: 2px;
  background: linear-gradient(
    var(--tm-amber),
    color-mix(in srgb, var(--tm-amber) 18%, transparent)
  );
  box-shadow: 0 0 10px color-mix(in srgb, var(--tm-amber) 35%, transparent);
}

.trace-event {
  position: relative;
  display: grid;
  grid-template-columns: 78px 18px minmax(0, 820px);
  gap: 8px;
  margin-bottom: 18px;
}

.trace-event:last-child {
  margin-bottom: 0;
}

.trace-time {
  padding-top: 12px;
  text-align: right;
}

.trace-time span {
  display: inline-block;
  padding: 2px 5px;
  max-width: 78px;
  background: color-mix(in srgb, var(--tm-tape) 72%, var(--tm-ink));
  color: var(--tm-ink);
  font-size: 0.68rem;
  line-height: 1.35;
  text-align: center;
  white-space: nowrap;
  border-radius: 1px;
  transform: rotate(-2deg);
  box-shadow: 0 2px 5px rgb(0 0 0 / 35%);
}

.is-alt .trace-time span {
  transform: rotate(1.5deg);
}

.is-unknown .trace-time span {
  background: transparent;
  border: 1px dashed var(--tm-text-muted);
  color: var(--tm-text-muted);
  box-shadow: none;
}

.trace-rail {
  position: relative;
}

.trace-dot {
  position: absolute;
  left: 1px;
  top: 16px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--tm-amber);
  border: 2px solid var(--tm-ink);
  box-shadow: 0 0 0 1px var(--tm-amber);
}

.trace-dot.is-conflict {
  background: var(--tm-crimson-solid);
  box-shadow:
    0 0 0 1px var(--tm-crimson),
    0 0 12px color-mix(in srgb, var(--tm-crimson) 55%, transparent);
}

.is-range .trace-dot {
  top: 10px;
  bottom: 10px;
  height: auto;
  width: 8px;
  left: 3px;
  border-radius: 4px;
  border: 0;
  box-shadow: 0 0 0 1px var(--tm-amber);
}

.is-range .trace-dot::before,
.is-range .trace-dot::after {
  content: '';
  position: absolute;
  left: -4px;
  width: 16px;
  height: 2px;
  background: var(--tm-amber);
}

.is-range .trace-dot::before {
  top: 0;
}

.is-range .trace-dot::after {
  bottom: 0;
}

.is-unknown .trace-dot {
  background: transparent;
  border: 2px dashed var(--tm-text-muted);
  box-shadow: none;
}

.trace-card {
  position: relative;
  padding: 14px 14px 16px;
  border: 1px solid var(--tm-parchment-edge);
  border-radius: 5px;
  background:
    repeating-linear-gradient(
      0deg,
      transparent 0 22px,
      color-mix(in srgb, var(--tm-parchment-muted) 7%, transparent) 22px 23px
    ),
    var(--tm-parchment);
  color: var(--tm-ink);
  box-shadow: 0 10px 24px rgb(0 0 0 / 40%);
  transform: rotate(0.35deg);
}

.is-alt .trace-card {
  transform: rotate(-0.35deg);
}

.trace-card::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -3px;
  height: 4px;
  background: var(--tm-parchment);
  clip-path: polygon(
    0 0,
    100% 0,
    100% 62%,
    96% 100%,
    92% 70%,
    88% 100%,
    84% 70%,
    80% 100%,
    76% 70%,
    72% 100%,
    68% 70%,
    64% 100%,
    60% 70%,
    56% 100%,
    52% 70%,
    48% 100%,
    44% 70%,
    40% 100%,
    36% 70%,
    32% 100%,
    28% 70%,
    24% 100%,
    20% 70%,
    16% 100%,
    12% 70%,
    8% 100%,
    4% 70%,
    0 100%
  );
}

.trace-pin {
  position: absolute;
  top: -7px;
  left: 18px;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: var(--tm-pin);
  box-shadow:
    0 2px 4px rgb(0 0 0 / 50%),
    inset -2px -2px 3px rgb(0 0 0 / 30%);
}

.trace-stamp {
  position: absolute;
  top: 10px;
  right: 11px;
  padding: 1px 6px;
  border: 2px double currentColor;
  border-radius: 3px;
  font-size: 0.62rem;
  letter-spacing: 0.08em;
  opacity: 0.78;
  transform: rotate(-7deg);
  pointer-events: none;
}

.trace-stamp.is-verified {
  color: var(--el-color-success);
}

.trace-stamp.is-testimony {
  color: var(--tm-tape);
}

.trace-stamp.is-doubt {
  color: var(--tm-crimson-solid);
}

.trace-title {
  margin: 0;
  padding-right: 52px;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1rem;
  line-height: 1.35;
}

.trace-description {
  margin: 6px 0 0;
  color: var(--tm-parchment-muted);
  font-size: 0.85rem;
  line-height: 1.55;
}

.trace-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 9px;
}

.trace-person {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px 2px 3px;
  border-radius: 999px;
  border: 1px solid var(--tm-parchment-edge);
  font-size: 0.75rem;
  color: var(--tm-parchment-muted);
}

.trace-person img,
.trace-initial {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  object-fit: cover;
  display: inline-grid;
  place-items: center;
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  font-size: 0.65rem;
}

.trace-conflict {
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--tm-crimson) 55%, transparent);
  color: var(--tm-crimson-solid);
  font-size: 0.72rem;
}

.trace-cite {
  margin-left: auto;
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid var(--tm-parchment-edge);
  border-radius: 4px;
  background: transparent;
  color: var(--tm-parchment-muted);
  font: inherit;
  font-size: 0.75rem;
  cursor: pointer;
}

.trace-cite:hover {
  border-color: var(--tm-amber);
  color: var(--tm-ink);
}

.trace-empty {
  margin: 12px 0 0;
  color: var(--tm-text-muted);
  font-size: 0.85rem;
}

@media (max-width: 560px) {
  .trace-list::before {
    left: 11px;
  }

  .trace-event {
    grid-template-columns: 0 18px minmax(0, 1fr);
    gap: 4px;
  }

  .trace-time {
    grid-column: 3;
    padding: 0 0 6px;
    text-align: left;
  }

  .trace-time span {
    max-width: none;
  }

  .trace-rail {
    grid-column: 2;
    grid-row: 1 / span 2;
  }

  .trace-card {
    grid-column: 3;
  }
}
</style>
