<script setup lang="ts">
import { ref } from 'vue'
import type { EvidenceView, TimelineItem } from '../../api/types'
import { stateLabel } from '../../assets/stageManifest'

export interface RailQuote {
  id: string
  speaker: string
  text: string
}
export interface RailPerson {
  id: string
  name: string
  identity: string
  displayState: string
}

const props = defineProps<{
  open: boolean
  evidence: EvidenceView[]
  presentedIds: readonly string[]
  quotes: RailQuote[]
  timeline: TimelineItem[]
  people: RailPerson[]
  busy: boolean
  canPresent: boolean
}>()

const emit = defineEmits<{
  'update:open': [open: boolean]
  present: [evidenceId: string]
  accuse: []
}>()

type TabId = 'evidence' | 'testimony' | 'timeline' | 'people'
const tab = ref<TabId>('evidence')

const KIND_LABELS: Record<string, string> = {
  DIGITAL: '电子证物',
  PHYSICAL: '现场物证',
  DOCUMENT: '档案文书',
  TESTIMONY: '口供记录',
}
const CREDIBILITY_LABELS: Record<string, string> = {
  VERIFIED: '已核验',
  UNVERIFIED: '未核验',
  DISPUTED: '存疑',
  REFUTED: '已证伪',
}

const tabs: { id: TabId; label: string; short: string }[] = [
  { id: 'evidence', label: '证物', short: '证物' },
  { id: 'testimony', label: '口供', short: '口供' },
  { id: 'timeline', label: '时间线', short: '时间' },
  { id: 'people', label: '人物', short: '人物' },
]

function countOf(id: TabId): number {
  if (id === 'evidence') return props.evidence.length
  if (id === 'testimony') return props.quotes.length
  if (id === 'timeline') return props.timeline.length
  return props.people.length
}

// 口供里只要有一条与证物冲突，就值得提醒玩家去指控配对。
const hasConflict = () => props.evidence.some((item) => item.known_conflicts.length > 0)

function choose(id: TabId) {
  tab.value = id
  if (!props.open) emit('update:open', true)
}

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind
}

function credibilityLabel(credibility: string): string {
  return CREDIBILITY_LABELS[credibility] ?? credibility
}
</script>

<template>
  <div class="dossier-dock">
    <aside v-if="open" class="panel" data-testid="dossier-panel">
      <header class="panel-head">
        <h3>卷宗</h3>
        <span class="sub">停电之夜 · 共 {{ evidence.length }} 件证物</span>
        <button
          type="button"
          class="icon-btn"
          data-testid="dossier-collapse"
          aria-label="收起卷宗"
          @click="emit('update:open', false)"
        >
          ✕
        </button>
      </header>

      <nav class="tabs" aria-label="卷宗分页">
        <button
          v-for="entry in tabs"
          :key="entry.id"
          type="button"
          class="tab"
          :class="{ on: tab === entry.id }"
          :data-testid="`rail-tab-${entry.id}`"
          :aria-current="tab === entry.id ? 'true' : undefined"
          @click="tab = entry.id"
        >
          {{ entry.label }} {{ countOf(entry.id) }}
        </button>
      </nav>

      <div class="panel-body">
        <ul v-if="tab === 'evidence'" class="list">
          <li
            v-for="item in evidence"
            :key="item.evidence_id"
            class="row"
            :class="{ conflict: item.known_conflicts.length > 0 }"
          >
            <div class="row-top">
              <span class="eid">{{ item.evidence_id }}</span>
              <span class="name">{{ item.name }}</span>
              <span v-if="item.known_conflicts.length" class="mark bad">冲突</span>
              <span v-else-if="presentedIds.includes(item.evidence_id)" class="mark">已出示</span>
            </div>
            <div class="row-bottom">
              <span>{{ kindLabel(item.kind) }} · {{ credibilityLabel(item.credibility) }}</span>
              <button
                type="button"
                class="act"
                :class="{ primary: item.known_conflicts.length > 0 }"
                :data-testid="`present-${item.evidence_id}`"
                :disabled="busy || !canPresent"
                @click="emit('present', item.evidence_id)"
              >
                出示
              </button>
            </div>
          </li>
          <li v-if="!evidence.length" class="empty">还没有取得证物。</li>
        </ul>

        <ul v-else-if="tab === 'testimony'" class="list">
          <li v-for="quote in quotes" :key="quote.id" class="row quote">
            <div class="row-top">
              <span class="speaker">{{ quote.speaker }}</span>
            </div>
            <p class="text" data-testid="dossier-interview-quote">{{ quote.text }}</p>
          </li>
          <li v-if="!quotes.length" class="empty">
            还没有记入卷宗的陈述。演到关键口供时按“记入卷宗”。
          </li>
        </ul>

        <ul v-else-if="tab === 'timeline'" class="list">
          <li v-for="item in timeline" :key="item.timeline_event_id" class="row">
            <div class="row-top">
              <span class="eid">{{ item.time_label }}</span>
              <span class="name">{{ item.title }}</span>
              <span v-if="item.known_conflicts.length" class="mark bad">
                {{ item.known_conflicts.length }} 处矛盾
              </span>
            </div>
          </li>
          <li v-if="!timeline.length" class="empty">时间线还是空的。</li>
        </ul>

        <ul v-else class="list">
          <li v-for="person in people" :key="person.id" class="row">
            <div class="row-top">
              <span class="name">{{ person.name }}</span>
              <span class="mark">{{ stateLabel(person.displayState) }}</span>
            </div>
            <div class="row-bottom">
              <span>{{ person.identity }}</span>
            </div>
          </li>
        </ul>
      </div>

      <footer class="panel-foot">
        <span class="note">
          {{ hasConflict() ? '已发现矛盾，可带着口供与证物去指控' : '先记入口供，再与证物配对' }}
        </span>
        <button type="button" class="act danger" data-testid="rail-accuse" @click="emit('accuse')">
          去指控配对
        </button>
      </footer>
    </aside>

    <nav class="rail" aria-label="卷宗" data-testid="dossier-rail">
      <button
        type="button"
        class="chevron"
        data-testid="dossier-toggle"
        :aria-expanded="open ? 'true' : 'false'"
        aria-controls="dossier-panel"
        @click="emit('update:open', !open)"
      >
        {{ open ? '›' : '‹' }}
      </button>
      <button
        v-for="entry in tabs"
        :key="entry.id"
        type="button"
        class="slot"
        :class="{ alert: entry.id !== 'evidence' && countOf(entry.id) > 0 && open === false }"
        :data-testid="`rail-slot-${entry.id}`"
        :aria-label="`${entry.label} ${countOf(entry.id)}`"
        @click="choose(entry.id)"
      >
        <span v-if="countOf(entry.id)" class="badge">{{ countOf(entry.id) }}</span>
        {{ entry.short }}
      </button>
    </nav>
  </div>
</template>

<style scoped>
.dossier-dock {
  position: absolute;
  right: 20px;
  top: 112px;
  bottom: 32px;
  z-index: 8;
  display: flex;
  gap: 10px;
  align-items: stretch;
}
.rail {
  width: 64px;
  border-radius: 10px;
  border: 1px solid var(--tm-border);
  background: color-mix(in srgb, var(--tm-surface) 92%, transparent);
  display: grid;
  grid-template-rows: auto;
  align-content: start;
  gap: 8px;
  padding: 8px 6px;
}
.chevron,
.slot {
  font: inherit;
  color: var(--tm-text-muted);
  background: var(--tm-cork);
  border: 1px solid var(--tm-border);
  border-radius: 8px;
  cursor: pointer;
}
.chevron {
  height: 32px;
  color: var(--tm-amber);
  font-size: 16px;
  line-height: 1;
}
.slot {
  position: relative;
  height: 56px;
  font-size: 11px;
  letter-spacing: 0.04em;
  writing-mode: vertical-rl;
  display: grid;
  place-items: center;
  margin-bottom: 8px;
}
.slot:hover,
.chevron:hover {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
}
.badge {
  position: absolute;
  top: -5px;
  right: -4px;
  min-width: 17px;
  height: 17px;
  padding: 0 3px;
  border-radius: 999px;
  background: var(--tm-amber);
  color: var(--tm-ink);
  font-size: 10.5px;
  font-weight: 700;
  writing-mode: horizontal-tb;
  display: grid;
  place-items: center;
}
.slot.alert .badge {
  background: var(--tm-crimson-solid);
  color: var(--tm-paper);
}

.panel {
  width: 400px;
  border-radius: 10px;
  border: 1px solid var(--tm-border);
  background: color-mix(in srgb, var(--tm-surface) 96%, transparent);
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  overflow: hidden;
}
.panel-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 14px 16px 10px;
}
.panel-head h3 {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 16px;
  font-weight: 600;
}
.sub {
  font-size: 11.5px;
  color: var(--tm-text-muted);
}
.icon-btn {
  margin-left: auto;
  width: 30px;
  height: 26px;
  background: transparent;
  border: 1px solid var(--tm-border);
  border-radius: 5px;
  color: var(--tm-text-muted);
  cursor: pointer;
  font: inherit;
}
.tabs {
  display: flex;
  gap: 6px;
  padding: 0 14px 12px;
  border-bottom: 1px solid var(--tm-border);
}
.tab {
  flex: 1;
  background: transparent;
  border: 1px solid var(--tm-border);
  border-radius: 6px;
  color: var(--tm-text-muted);
  font: inherit;
  font-size: 12.5px;
  padding: 7px 0;
  cursor: pointer;
}
.tab.on {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
  background: color-mix(in srgb, var(--tm-amber) 12%, transparent);
}
.panel-body {
  overflow-y: auto;
  scrollbar-width: thin;
}
.list {
  list-style: none;
  margin: 0;
  padding: 12px;
  display: grid;
  gap: 8px;
  align-content: start;
}
.row {
  border: 1px solid var(--tm-border);
  border-radius: 8px;
  background: var(--tm-cork);
  padding: 10px 12px;
  display: grid;
  gap: 7px;
}
.row.conflict {
  border-color: color-mix(in srgb, var(--tm-crimson-text) 45%, transparent);
}
.row-top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.eid {
  color: var(--tm-amber);
  font-weight: 700;
  font-size: 12.5px;
}
.speaker {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  color: var(--tm-amber);
  font-size: 13px;
}
.name {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  color: var(--tm-paper);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.text {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--tm-paper);
}
.row-bottom {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  color: var(--tm-text-muted);
}
.mark {
  font-size: 10.5px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--tm-border);
  color: var(--tm-text-muted);
}
.mark.bad {
  color: var(--tm-crimson-text);
  border-color: color-mix(in srgb, var(--tm-crimson-text) 50%, transparent);
}
.act {
  margin-left: auto;
  min-height: 30px;
  padding: 0 12px;
  border-radius: 6px;
  border: 1px solid var(--tm-border);
  background: transparent;
  color: var(--tm-paper);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
}
.act.primary {
  background: var(--tm-amber);
  border-color: var(--tm-amber);
  color: var(--tm-ink);
  font-weight: 700;
}
.act.danger {
  background: var(--tm-crimson-solid);
  border-color: var(--tm-crimson-solid);
  color: var(--tm-paper);
  font-weight: 700;
}
.act:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.empty {
  padding: 18px 10px;
  text-align: center;
  font-size: 12.5px;
  color: var(--tm-text-muted);
}
.panel-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-top: 1px solid var(--tm-border);
}
.note {
  flex: 1;
  font-size: 11.5px;
  color: var(--tm-text-muted);
}
</style>
