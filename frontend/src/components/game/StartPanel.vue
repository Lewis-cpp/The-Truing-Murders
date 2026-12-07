<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElButton, ElEmpty, ElPopconfirm } from 'element-plus'
import type { CaseSummary, VisitorCaseRecord } from '../../api/types'
import { caseMetaFor, type CaseDossierMeta, type CaseMode } from '../../assets/stageManifest'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

type DifficultyFilter = 'all' | 'entry' | 'mid' | 'hard'
type ModeFilter = 'all' | CaseMode
type LobbyTab = 'cases' | 'records'

interface CaseEntry {
  item: CaseSummary
  meta: CaseDossierMeta
}

const DIFFICULTY_OPTIONS: ReadonlyArray<{ value: DifficultyFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'entry', label: '入门' },
  { value: 'mid', label: '进阶' },
  { value: 'hard', label: '困难' },
]

const MODE_OPTIONS: ReadonlyArray<{ value: ModeFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: '3d', label: '3D现场' },
  { value: '2d', label: '2D本格' },
]

const VERDICT_LABELS: Record<string, string> = {
  CORRECT: '真相大白',
  PARTIALLY_CORRECT: '部分成立',
  INCORRECT: '推理失误',
}

const game = useGameStore()
const stage = useStageStore()

const activeTab = ref<LobbyTab>('cases')
const difficultyFilter = ref<DifficultyFilter>('all')
const modeFilter = ref<ModeFilter>('all')
const chosenKey = ref<string | null>(null)
const failedCovers = ref<Record<string, boolean>>({})
const failedPortraits = ref<Record<string, boolean>>({})

const visitorRecords = computed(() => game.visitorRecords)
const activeSession = computed(() => game.view?.session ?? null)
const isSelectedActiveCase = computed(
  () =>
    Boolean(activeSession.value) &&
    selectedEntry.value?.item.case_id === activeSession.value?.case_id,
)

function keyOf(item: CaseSummary): string {
  return `${item.case_id}:${item.case_version}`
}

const caseEntries = computed<CaseEntry[]>(() =>
  game.cases.map((item) => ({
    item,
    meta: caseMetaFor(item.case_id, item),
  })),
)

function matchesDifficulty(difficulty: number, filter: DifficultyFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'entry') return difficulty <= 2
  if (filter === 'mid') return difficulty === 3
  return difficulty >= 4
}

const filteredEntries = computed<CaseEntry[]>(() =>
  caseEntries.value.filter(
    ({ meta }) =>
      matchesDifficulty(meta.difficulty, difficultyFilter.value) &&
      (modeFilter.value === 'all' || meta.mode === modeFilter.value),
  ),
)

const hasActiveFilter = computed(
  () => difficultyFilter.value !== 'all' || modeFilter.value !== 'all',
)

const selectedEntry = computed<CaseEntry | null>(() => {
  const list = filteredEntries.value
  if (!list.length) return null
  if (chosenKey.value) {
    const found = list.find((entry) => keyOf(entry.item) === chosenKey.value)
    if (found) return found
  }
  return list[0]
})

const selectedKey = computed<string | null>(() =>
  selectedEntry.value ? keyOf(selectedEntry.value.item) : null,
)

watch(
  filteredEntries,
  (list) => {
    if (!list.length) return
    if (!chosenKey.value || !list.some((entry) => keyOf(entry.item) === chosenKey.value)) {
      const activeMatch = activeSession.value
        ? list.find((entry) => entry.item.case_id === activeSession.value?.case_id)
        : undefined
      chosenKey.value = keyOf((activeMatch ?? list[0]).item)
    }
  },
  { immediate: true },
)

const solvedCaseIds = computed<Set<string>>(() => {
  const set = new Set<string>()
  for (const record of visitorRecords.value?.records ?? []) {
    if (record.verdict_category === 'CORRECT') set.add(record.case_id)
  }
  return set
})

const bestRecordByCase = computed<Record<string, VisitorCaseRecord>>(() => {
  const map: Record<string, VisitorCaseRecord> = {}
  for (const record of visitorRecords.value?.records ?? []) {
    const existing = map[record.case_id]
    if (!existing || Number(record.score) > Number(existing.score)) {
      map[record.case_id] = record
    }
  }
  return map
})

const selectedBestRecord = computed<VisitorCaseRecord | null>(() => {
  const caseId = selectedEntry.value?.item.case_id
  return caseId ? (bestRecordByCase.value[caseId] ?? null) : null
})

function formatScore(raw: string | null | undefined): string {
  if (!raw) return ''
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return raw
  return Number.isInteger(parsed) ? String(parsed) : parsed.toFixed(1)
}

const careerSummaryText = computed<string>(() => {
  const summary = visitorRecords.value
  if (!summary || summary.total_finished === 0) {
    return '已破案 0 · 尚无结案记录'
  }
  const totalDenominator = Math.max(game.cases.length, summary.solved_count)
  const solvedLabel =
    totalDenominator > 0
      ? `已破案 ${summary.solved_count}/${totalDenominator}`
      : `已破案 ${summary.solved_count}`
  const parts = [solvedLabel]
  if (summary.best_rating) {
    parts.push(`最高评级 ${summary.best_rating}`)
  }
  if (summary.best_score) {
    parts.push(`最高 ${formatScore(summary.best_score)}分`)
  }
  return parts.join(' · ')
})

function difficultyLabel(level: number): string {
  if (level <= 2) return '入门'
  if (level === 3) return '进阶'
  return '困难'
}

function modeTapeLabel(mode: CaseMode): string {
  return mode === '3d' ? '3D + AI' : '2D 本格'
}

function modeDetailLabel(mode: CaseMode): string {
  return mode === '3d' ? '3D现场 + AI审讯' : '2D本格 + AI审讯'
}

function stampFor(item: CaseSummary): { text: string; tone: 'solved' | 'active' | 'pending' } {
  if (activeSession.value?.case_id === item.case_id) return { text: '侦查中', tone: 'active' }
  if (solvedCaseIds.value.has(item.case_id)) return { text: '已侦破', tone: 'solved' }
  if (selectedKey.value === keyOf(item)) return { text: '阅卷中', tone: 'active' }
  return { text: '待侦破', tone: 'pending' }
}

function verdictLabel(category: string): string {
  return VERDICT_LABELS[category] ?? category
}

function formatDate(iso: string | null): string {
  if (!iso) return '时间未知'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function selectCase(item: CaseSummary) {
  chosenKey.value = keyOf(item)
}

function resetFilters() {
  difficultyFilter.value = 'all'
  modeFilter.value = 'all'
}

function markCoverFailed(caseId: string) {
  failedCovers.value = { ...failedCovers.value, [caseId]: true }
}

function portraitCacheKey(caseId: string, characterId: string): string {
  return `${caseId}:${characterId}`
}

function markPortraitFailed(caseId: string, characterId: string) {
  const key = portraitCacheKey(caseId, characterId)
  failedPortraits.value = { ...failedPortraits.value, [key]: true }
}

onMounted(() => {
  void game.loadVisitorRecords()
})
</script>

<template>
  <!-- Fallback scrim if a live 3D cover is active behind the lobby. -->
  <div v-if="stage.world3d" class="lobby-scrim" aria-hidden="true" />
  <section class="stage-lobby" :class="{ live: stage.world3d }" aria-label="案件卷宗大厅">
    <!-- Top detective career bar -->
    <header class="lobby-topbar">
      <div class="brand-cluster">
        <span class="brand-emblem" aria-hidden="true">
          <svg viewBox="0 0 28 28" width="22" height="22" fill="none" focusable="false">
            <circle cx="12.5" cy="12.5" r="7.5" stroke="currentColor" stroke-width="1.8" />
            <path
              d="M18.2 18.2L24 24"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
            />
            <circle cx="12.5" cy="12.5" r="2.8" stroke="currentColor" stroke-width="1.4" />
          </svg>
        </span>
        <div class="brand-copy">
          <span class="brand-name">THE TRUING MURDERS · 卷宗大厅</span>
        </div>
      </div>

      <nav class="lobby-nav" aria-label="大厅视图切换">
        <button
          type="button"
          class="nav-tab"
          data-testid="tab-cases"
          :aria-pressed="activeTab === 'cases'"
          @click="activeTab = 'cases'"
        >
          悬案追踪
        </button>
        <button
          type="button"
          class="nav-tab"
          data-testid="tab-records"
          :aria-pressed="activeTab === 'records'"
          @click="activeTab = 'records'"
        >
          我的侦探档案
        </button>
      </nav>

      <div class="career-cluster">
        <button type="button" class="resume-topbar-btn" @click="stage.openHome()">
          返回案件目录
        </button>
        <button
          v-if="activeSession"
          type="button"
          class="resume-topbar-btn"
          data-testid="resume-current-case"
          @click="stage.closeLobby()"
        >
          继续：{{ activeSession.title }}
        </button>

        <div class="career-pill" data-testid="career-summary">
          <svg
            class="career-icon"
            viewBox="0 0 20 20"
            width="16"
            height="16"
            fill="none"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M10 2.5L12.2 7L17 7.7L13.5 11.1L14.3 15.9L10 13.6L5.7 15.9L6.5 11.1L3 7.7L7.8 7L10 2.5Z"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
          </svg>
          <span>{{ careerSummaryText }}</span>
        </div>

        <button
          type="button"
          class="settings-trigger"
          data-testid="open-settings"
          aria-label="音画设置"
          title="音画设置"
          @click="stage.settingsOpen = true"
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            aria-hidden="true"
            focusable="false"
          >
            <circle cx="12" cy="12" r="3.2" stroke="currentColor" stroke-width="1.8" />
            <path
              d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </div>
    </header>

    <!-- Detective Career Archive View -->
    <section
      v-if="activeTab === 'records'"
      class="records-board tm-cork-surface"
      aria-label="我的侦探档案"
      data-testid="career-records-panel"
    >
      <div class="records-card tm-parchment-card">
        <div class="records-head">
          <div>
            <p class="records-eyebrow">DETECTIVE DOSSIER · 个人履历</p>
            <h1 class="records-title">我的侦探档案</h1>
          </div>
          <button
            type="button"
            class="records-back-btn"
            data-testid="back-to-cases"
            @click="activeTab = 'cases'"
          >
            返回悬案卷宗库
          </button>
        </div>

        <div class="records-stats tm-double-frame">
          <div class="stat-cell">
            <span class="stat-label">已破案件</span>
            <strong class="stat-value">{{ visitorRecords?.solved_count ?? 0 }}</strong>
          </div>
          <div class="stat-cell">
            <span class="stat-label">累计结案</span>
            <strong class="stat-value">{{ visitorRecords?.total_finished ?? 0 }}</strong>
          </div>
          <div class="stat-cell">
            <span class="stat-label">最高评级</span>
            <strong class="stat-value">{{ visitorRecords?.best_rating ?? '—' }}</strong>
          </div>
          <div class="stat-cell">
            <span class="stat-label">最高得分</span>
            <strong class="stat-value">
              {{
                visitorRecords?.best_score
                  ? `${formatScore(visitorRecords.best_score)}/${formatScore(visitorRecords.best_max_score) || '100'}`
                  : '—'
              }}
            </strong>
          </div>
        </div>

        <div v-if="!visitorRecords?.records.length" class="records-empty">
          <p>尚无已结案的卷宗记录。选择一宗悬案展开勘查与审讯，结案后将归档于此。</p>
        </div>

        <ul v-else class="records-list">
          <li
            v-for="record in visitorRecords.records"
            :key="record.session_id"
            class="record-row"
            :data-testid="`career-record-${record.session_id}`"
          >
            <div class="record-main">
              <strong class="record-case-title">{{ record.title }}</strong>
              <span class="record-meta">
                {{ verdictLabel(record.verdict_category) }} · {{ formatDate(record.finished_at) }}
              </span>
            </div>
            <div class="record-score-group">
              <span class="record-score">
                {{ formatScore(record.score) }}/{{ formatScore(record.max_score) }}
              </span>
              <span class="record-rating-seal">{{ record.rating }}</span>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <!-- Primary Two-Column Dark Noir Dossier Lobby -->
    <div v-else class="dossier-grid">
      <!-- Left Column: Case Archive Library -->
      <section class="dossier-library" aria-label="悬案卷宗库">
        <div class="library-header">
          <div class="library-title-row">
            <h1 class="lobby-title">悬案卷宗库</h1>
            <div class="library-title-meta">
              <span class="library-count" aria-live="polite">
                {{ filteredEntries.length }}/{{ caseEntries.length }} 卷
              </span>
              <button
                v-if="hasActiveFilter"
                type="button"
                class="clear-filter-link"
                data-testid="clear-filters"
                @click="resetFilters"
              >
                清除筛选
              </button>
            </div>
          </div>

          <div class="filter-panel">
            <div class="filter-row" role="group" aria-label="按难度筛选">
              <span class="filter-label">难度</span>
              <div class="filter-pills">
                <button
                  v-for="opt in DIFFICULTY_OPTIONS"
                  :key="opt.value"
                  type="button"
                  class="filter-pill"
                  :data-testid="`filter-difficulty-${opt.value}`"
                  :aria-pressed="difficultyFilter === opt.value"
                  @click="difficultyFilter = opt.value"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <div class="filter-row" role="group" aria-label="按模式筛选">
              <span class="filter-label">模式</span>
              <div class="filter-pills">
                <button
                  v-for="opt in MODE_OPTIONS"
                  :key="opt.value"
                  type="button"
                  class="filter-pill"
                  :data-testid="`filter-mode-${opt.value}`"
                  :aria-pressed="modeFilter === opt.value"
                  @click="modeFilter = opt.value"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>
          </div>
        </div>

        <ElEmpty
          v-if="!game.cases.length"
          description="尚无已发布案件，请先在后端导入案件。"
          class="library-empty"
        />

        <div v-else-if="!filteredEntries.length" class="filter-empty" data-testid="filter-empty">
          <p class="filter-empty-text">当前筛选条件下暂无匹配卷宗。</p>
          <button
            type="button"
            class="reset-filter-btn"
            data-testid="reset-filters"
            @click="resetFilters"
          >
            重置筛选条件
          </button>
        </div>

        <div v-else class="case-list">
          <article
            v-for="entry in filteredEntries"
            :key="keyOf(entry.item)"
            class="case-card"
            :class="{ selected: selectedKey === keyOf(entry.item) }"
            :data-testid="`case-card-${entry.item.case_id}`"
            @click="selectCase(entry.item)"
          >
            <div class="folder-tab" aria-hidden="true" />

            <div class="folder-inner">
              <!-- Polaroid-framed thumbnail with pure CSS paperclip & tape label -->
              <div class="folder-thumb-wrap">
                <span class="tm-paperclip card-paperclip" aria-hidden="true" />
                <span class="tm-tape-label card-tape">
                  {{ modeTapeLabel(entry.meta.mode) }}
                </span>

                <div class="folder-thumb">
                  <img
                    v-if="entry.meta.coverImage && !failedCovers[entry.item.case_id]"
                    class="thumb-img"
                    :src="entry.meta.coverImage"
                    :alt="`${entry.item.title}卷宗封面`"
                    loading="lazy"
                    @error="markCoverFailed(entry.item.case_id)"
                  />
                  <div
                    v-else
                    class="thumb-fallback"
                    :style="{ background: entry.meta.coverFallback }"
                    aria-hidden="true"
                  >
                    <svg viewBox="0 0 120 80" width="92" height="62" fill="none" focusable="false">
                      <rect
                        x="10"
                        y="10"
                        width="100"
                        height="60"
                        rx="3"
                        stroke="currentColor"
                        stroke-opacity="0.35"
                        stroke-dasharray="4 3"
                      />
                      <path
                        d="M22 54H98M30 54V32C30 27 34 24 40 24H80C86 24 90 27 90 32V54"
                        stroke="currentColor"
                        stroke-width="1.6"
                        stroke-opacity="0.7"
                      />
                      <rect
                        x="38"
                        y="31"
                        width="12"
                        height="10"
                        rx="1.5"
                        stroke="currentColor"
                        stroke-opacity="0.75"
                      />
                      <rect
                        x="54"
                        y="31"
                        width="12"
                        height="10"
                        rx="1.5"
                        stroke="currentColor"
                        stroke-opacity="0.75"
                      />
                      <rect
                        x="70"
                        y="31"
                        width="12"
                        height="10"
                        rx="1.5"
                        stroke="currentColor"
                        stroke-opacity="0.75"
                      />
                      <circle cx="40" cy="58" r="3" stroke="currentColor" stroke-opacity="0.65" />
                      <circle cx="80" cy="58" r="3" stroke="currentColor" stroke-opacity="0.65" />
                    </svg>
                    <span class="fallback-code">{{ entry.meta.caseCode }}</span>
                  </div>
                </div>
              </div>

              <!-- Folder Body -->
              <div class="folder-body">
                <span class="case-code">{{ entry.meta.caseCode }}</span>
                <h2 class="case-title">
                  <button
                    type="button"
                    class="case-title-trigger"
                    :aria-pressed="selectedKey === keyOf(entry.item)"
                    @click.stop="selectCase(entry.item)"
                  >
                    {{ entry.item.title }}
                  </button>
                </h2>

                <div class="card-tags">
                  <span v-for="tag in entry.meta.tags.slice(0, 3)" :key="tag" class="card-tag">
                    {{ tag }}
                  </span>
                </div>

                <p class="synopsis">{{ entry.item.synopsis }}</p>

                <div class="folder-foot">
                  <div class="card-metrics">
                    <span class="metric-item">
                      <svg
                        viewBox="0 0 16 16"
                        width="13"
                        height="13"
                        fill="none"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <circle cx="8" cy="8" r="6.2" stroke="currentColor" stroke-width="1.4" />
                        <path
                          d="M8 4.6V8.3L10.6 9.8"
                          stroke="currentColor"
                          stroke-width="1.4"
                          stroke-linecap="round"
                        />
                      </svg>
                      <span>{{ entry.meta.estimatedMinutes }}分钟</span>
                    </span>

                    <span
                      class="metric-item stars-group"
                      role="img"
                      :aria-label="`难度 ${entry.meta.difficulty} / 5 星`"
                    >
                      <svg
                        v-for="star in 5"
                        :key="star"
                        class="star-icon"
                        :class="{ filled: star <= entry.meta.difficulty }"
                        viewBox="0 0 16 16"
                        width="13"
                        height="13"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path
                          d="M8 1.6L9.9 5.5L14.2 6.1L11.1 9.1L11.8 13.4L8 11.4L4.2 13.4L4.9 9.1L1.8 6.1L6.1 5.5L8 1.6Z"
                          :fill="star <= entry.meta.difficulty ? 'currentColor' : 'none'"
                          stroke="currentColor"
                          stroke-width="1.2"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </span>

                    <span class="metric-item metric-location">
                      <svg
                        viewBox="0 0 16 16"
                        width="13"
                        height="13"
                        fill="none"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path
                          d="M8 14C8 14 12.5 10.2 12.5 6.5A4.5 4.5 0 1 0 3.5 6.5C3.5 10.2 8 14 8 14Z"
                          stroke="currentColor"
                          stroke-width="1.4"
                        />
                        <circle cx="8" cy="6.5" r="1.5" fill="currentColor" />
                      </svg>
                      <span>{{ entry.meta.location }}</span>
                    </span>
                  </div>

                  <span class="dossier-stamp" :class="`tone-${stampFor(entry.item).tone}`">
                    {{ stampFor(entry.item).text }}
                  </span>
                </div>
              </div>
            </div>
          </article>
        </div>
      </section>

      <!-- Right Column: Torn-Paper Case Briefing -->
      <aside class="briefing-column" aria-label="案件卷宗简报" data-testid="case-briefing">
        <div v-if="!selectedEntry" class="briefing-placeholder tm-parchment-card">
          <p class="briefing-placeholder-title">未选定案件卷宗</p>
          <p class="briefing-placeholder-copy">
            请从左侧悬案卷宗库选择一宗案件，或重置筛选条件以查阅案件简报。
          </p>
        </div>

        <div v-else class="briefing-sheet">
          <!-- Cover Banner with Seamless Torn-Paper Transition -->
          <div class="briefing-banner" :style="{ background: selectedEntry.meta.coverFallback }">
            <img
              v-if="selectedEntry.meta.coverImage && !failedCovers[selectedEntry.item.case_id]"
              class="briefing-banner-img"
              :src="selectedEntry.meta.coverImage"
              :alt="`${selectedEntry.item.title}现场封面`"
              @error="markCoverFailed(selectedEntry.item.case_id)"
            />
            <div v-else class="briefing-banner-motif" aria-hidden="true">
              <svg viewBox="0 0 320 120" width="280" height="105" fill="none" focusable="false">
                <path
                  d="M16 92H304M46 92V42C46 32 54 26 66 26H254C266 26 274 32 274 42V92"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-opacity="0.45"
                />
                <rect
                  x="68"
                  y="42"
                  width="32"
                  height="24"
                  rx="2"
                  stroke="currentColor"
                  stroke-opacity="0.55"
                />
                <rect
                  x="114"
                  y="42"
                  width="32"
                  height="24"
                  rx="2"
                  stroke="currentColor"
                  stroke-opacity="0.55"
                />
                <rect
                  x="160"
                  y="42"
                  width="32"
                  height="24"
                  rx="2"
                  stroke="currentColor"
                  stroke-opacity="0.55"
                />
                <rect
                  x="206"
                  y="42"
                  width="32"
                  height="24"
                  rx="2"
                  stroke="currentColor"
                  stroke-opacity="0.55"
                />
                <path
                  d="M16 104H304"
                  stroke="currentColor"
                  stroke-dasharray="10 6"
                  stroke-opacity="0.3"
                />
              </svg>
            </div>

            <div class="briefing-banner-badge">
              <span>案件卷宗简报 · {{ selectedEntry.meta.caseCode }}</span>
            </div>

            <!-- Jagged Torn-Paper Edge Transition into Parchment -->
            <svg
              class="torn-edge-svg"
              viewBox="0 0 600 28"
              preserveAspectRatio="none"
              aria-hidden="true"
              focusable="false"
            >
              <path
                class="torn-edge-shadow"
                d="M0 16 L18 11 L34 19 L55 9 L74 17 L96 8 L119 18 L142 10 L165 20 L188 11 L212 17 L237 7 L260 18 L286 10 L312 19 L336 9 L362 17 L388 8 L412 18 L439 11 L463 20 L488 10 L514 17 L539 9 L566 18 L584 12 L600 16 L600 28 L0 28 Z"
              />
              <path
                class="torn-edge-paper"
                d="M0 19 L18 14 L34 22 L55 12 L74 20 L96 11 L119 21 L142 13 L165 23 L188 14 L212 20 L237 10 L260 21 L286 13 L312 22 L336 12 L362 20 L388 11 L412 21 L439 14 L463 23 L488 13 L514 20 L539 12 L566 21 L584 15 L600 19 L600 28 L0 28 Z"
              />
            </svg>
          </div>

          <!-- Warm Parchment Briefing Body -->
          <div class="briefing-body tm-parchment-card">
            <div class="briefing-head">
              <h2 class="briefing-title">{{ selectedEntry.item.title }}</h2>
              <div class="briefing-stars">
                <span class="sr-only">案件难度 {{ selectedEntry.meta.difficulty }} / 5 星</span>
                <span class="briefing-stars-label" aria-hidden="true">难度</span>
                <svg
                  v-for="star in 5"
                  :key="star"
                  class="briefing-star-icon"
                  :class="{ filled: star <= selectedEntry.meta.difficulty }"
                  viewBox="0 0 16 16"
                  width="16"
                  height="16"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d="M8 1.6L9.9 5.5L14.2 6.1L11.1 9.1L11.8 13.4L8 11.4L4.2 13.4L4.9 9.1L1.8 6.1L6.1 5.5L8 1.6Z"
                    :fill="star <= selectedEntry.meta.difficulty ? 'currentColor' : 'none'"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linejoin="round"
                  />
                </svg>
              </div>
            </div>

            <!-- Vintage Double-Line Metadata Box -->
            <dl class="briefing-meta-box tm-double-frame" data-testid="briefing-meta">
              <div class="meta-cell">
                <dt>案发地</dt>
                <dd>{{ selectedEntry.meta.location }}</dd>
              </div>
              <div class="meta-cell">
                <dt>难度</dt>
                <dd>
                  {{ difficultyLabel(selectedEntry.meta.difficulty) }}（{{
                    selectedEntry.meta.difficulty
                  }}/5）
                </dd>
              </div>
              <div class="meta-cell">
                <dt>预计时长</dt>
                <dd>约 {{ selectedEntry.meta.estimatedMinutes }} 分钟</dd>
              </div>
              <div class="meta-cell">
                <dt>模式</dt>
                <dd>{{ modeDetailLabel(selectedEntry.meta.mode) }}</dd>
              </div>
            </dl>

            <!-- Case Synopsis -->
            <section class="briefing-section" aria-label="背景介绍">
              <h3 class="briefing-subhead">
                <svg
                  viewBox="0 0 18 18"
                  width="16"
                  height="16"
                  fill="none"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d="M3 3.5H12.5L15 6V14.5H3V3.5Z"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M5.5 8H12.5M5.5 11H10.5"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="round"
                  />
                </svg>
                <span>背景介绍</span>
              </h3>
              <p class="briefing-synopsis">{{ selectedEntry.item.synopsis }}</p>

              <p
                v-if="selectedBestRecord"
                class="briefing-history-stamp"
                data-testid="briefing-history"
              >
                历史最佳：{{ verdictLabel(selectedBestRecord.verdict_category) }} ·
                {{ selectedBestRecord.rating }}级（{{ formatScore(selectedBestRecord.score) }}/{{
                  formatScore(selectedBestRecord.max_score)
                }}）
              </p>
            </section>

            <!-- Taped Polaroid Character Preview Strip -->
            <section class="briefing-section" aria-label="相关人员">
              <h3 class="briefing-subhead">
                <svg
                  viewBox="0 0 18 18"
                  width="16"
                  height="16"
                  fill="none"
                  aria-hidden="true"
                  focusable="false"
                >
                  <circle cx="6.5" cy="6" r="2.5" stroke="currentColor" stroke-width="1.4" />
                  <path
                    d="M2.2 14.5C2.5 11.8 4.2 10.5 6.5 10.5C8.8 10.5 10.5 11.8 10.8 14.5"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                  <circle cx="12.2" cy="6.8" r="2" stroke="currentColor" stroke-width="1.3" />
                  <path
                    d="M10.5 14.5C10.8 12.6 11.8 11.5 13.4 11.5C14.8 11.5 15.7 12.5 16 14.5"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="round"
                  />
                </svg>
                <span>相关人员</span>
              </h3>

              <ul
                v-if="selectedEntry.meta.characters.length"
                class="polaroid-strip"
                data-testid="briefing-characters"
              >
                <li
                  v-for="(character, index) in selectedEntry.meta.characters"
                  :key="character.id"
                  class="polaroid-card tm-polaroid"
                  :class="index % 2 === 0 ? 'tilt-left' : 'tilt-right'"
                  :data-testid="`preview-character-${character.id}`"
                >
                  <span class="polaroid-tape" aria-hidden="true" />
                  <div class="polaroid-photo">
                    <img
                      v-if="
                        character.portrait &&
                        !failedPortraits[portraitCacheKey(selectedEntry.item.case_id, character.id)]
                      "
                      :src="character.portrait"
                      :alt="`${character.name}，${character.role}`"
                      loading="lazy"
                      @error="markPortraitFailed(selectedEntry.item.case_id, character.id)"
                    />
                    <div
                      v-else
                      class="polaroid-silhouette"
                      :data-testid="`silhouette-${character.id}`"
                      aria-hidden="true"
                    >
                      <svg viewBox="0 0 80 96" width="64" height="76" fill="none" focusable="false">
                        <circle cx="40" cy="31" r="14" fill="currentColor" fill-opacity="0.28" />
                        <path
                          d="M16 84C18 64 28 54 40 54C52 54 62 64 64 84"
                          fill="currentColor"
                          fill-opacity="0.28"
                        />
                        <rect
                          x="6"
                          y="6"
                          width="68"
                          height="84"
                          stroke="currentColor"
                          stroke-opacity="0.24"
                          stroke-dasharray="3 3"
                        />
                      </svg>
                      <span class="silhouette-initial">{{ character.name.slice(0, 1) }}</span>
                    </div>
                  </div>
                  <div class="polaroid-caption">
                    <span class="polaroid-name">{{ character.name }}</span>
                    <span class="polaroid-role">{{ character.role }}</span>
                  </div>
                </li>
              </ul>

              <p v-else class="polaroid-empty" data-testid="briefing-characters-empty">
                相关人员档案将于进入案发现场后展开。
              </p>
            </section>

            <!-- Primary CTA Footer preserving save-replacement contract -->
            <footer class="briefing-footer">
              <ElPopconfirm
                v-if="game.unsupported"
                title="新的一局会成为当前存档；无法读取的旧存档仍会保留。确定开始？"
                confirm-button-text="开始"
                cancel-button-text="取消"
                @confirm="game.start(selectedEntry.item)"
              >
                <template #reference>
                  <ElButton
                    type="danger"
                    class="briefing-cta"
                    data-testid="start-game"
                    :data-case-id="selectedEntry.item.case_id"
                    :loading="game.busy"
                  >
                    开始新的一局
                  </ElButton>
                </template>
              </ElPopconfirm>
              <div
                v-else-if="activeSession && isSelectedActiveCase"
                class="briefing-footer-actions"
              >
                <ElButton
                  type="danger"
                  class="briefing-cta"
                  data-testid="resume-case"
                  :data-case-id="selectedEntry.item.case_id"
                  @click="stage.closeLobby()"
                >
                  继续侦查当前案件 &gt;&gt;
                </ElButton>
                <ElPopconfirm
                  title="重开会清空本案当前进度并开启新存档。确定重开？"
                  confirm-button-text="确认重开"
                  cancel-button-text="取消"
                  @confirm="game.restart(selectedEntry.item)"
                >
                  <template #reference>
                    <ElButton
                      class="briefing-restart-btn"
                      data-testid="start-game"
                      :data-case-id="selectedEntry.item.case_id"
                      :loading="game.busy"
                    >
                      重开本案
                    </ElButton>
                  </template>
                </ElPopconfirm>
              </div>
              <ElPopconfirm
                v-else-if="activeSession"
                :title="`切换至《${selectedEntry.item.title}》将开启新存档并替换当前《${activeSession.title}》进度。确定前往？`"
                confirm-button-text="确认切换"
                cancel-button-text="取消"
                @confirm="game.restart(selectedEntry.item)"
              >
                <template #reference>
                  <ElButton
                    type="danger"
                    class="briefing-cta"
                    data-testid="start-game"
                    :data-case-id="selectedEntry.item.case_id"
                    :loading="game.busy"
                  >
                    切换并前往案发现场 &gt;&gt;
                  </ElButton>
                </template>
              </ElPopconfirm>
              <ElButton
                v-else
                type="danger"
                class="briefing-cta"
                data-testid="start-game"
                :data-case-id="selectedEntry.item.case_id"
                :loading="game.busy"
                @click="game.start(selectedEntry.item)"
              >
                前往案发现场 &gt;&gt;
              </ElButton>
            </footer>
          </div>
        </div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
/* Fallback scrim when live 3D cover is active behind the lobby. */
.lobby-scrim {
  position: fixed;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: color-mix(in srgb, var(--tm-ink) 84%, transparent);
}

.stage-lobby {
  box-sizing: border-box;
  width: 100%;
  max-width: 1360px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow-x: clip;
}

/* ---------- Top Detective Career Bar ---------- */
.lobby-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 18px;
  padding: 8px 16px;
  background: var(--tm-surface);
  border: 1px solid var(--tm-border);
  border-radius: 8px;
  box-shadow: var(--tm-shadow-paper);
}

.brand-cluster {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.brand-emblem {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid var(--tm-amber);
  background: color-mix(in srgb, var(--tm-amber) 14%, var(--tm-ink));
  color: var(--tm-amber);
  flex-shrink: 0;
}

.brand-name {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 0.96rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--tm-paper);
}

.lobby-nav {
  display: flex;
  align-items: center;
  gap: 8px;
}

.nav-tab {
  min-height: 44px;
  padding: 0 14px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--tm-text-muted);
  font: inherit;
  font-size: 0.95rem;
  font-weight: 600;
  cursor: pointer;
  transition: border-color var(--tm-motion-duration);
}

.nav-tab[aria-pressed='true'] {
  color: var(--tm-paper);
  border-bottom-color: var(--tm-amber);
}

.nav-tab:hover {
  color: var(--tm-paper);
}

.career-cluster {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.career-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 36px;
  padding: 4px 14px;
  border-radius: 999px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  font-size: 0.85rem;
}

.career-icon {
  color: var(--tm-amber);
  flex-shrink: 0;
}

.settings-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  border-radius: 8px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  cursor: pointer;
  transition:
    border-color var(--tm-motion-duration),
    transform var(--tm-motion-duration);
}

.settings-trigger:hover {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
}

/* ---------- Two-Column Dossier Grid ---------- */
.dossier-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.06fr) minmax(0, 0.94fr);
  gap: 24px;
  align-items: start;
}

/* ---------- Left Column: Case Archive Library ---------- */
.dossier-library {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px;
  border-radius: 10px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork);
  box-shadow: var(--tm-shadow-paper);
}

.library-header {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.library-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.library-title-meta {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.clear-filter-link {
  min-height: 44px;
  padding: 0 12px;
  border-radius: 6px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
  color: var(--tm-amber);
  font: inherit;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  transition: border-color var(--tm-motion-duration);
}

.clear-filter-link:hover {
  border-color: var(--tm-amber);
}

.lobby-title {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: clamp(1.4rem, 2.2vw, 1.75rem);
  color: var(--tm-paper);
  letter-spacing: 0.06em;
}

.library-count {
  font-size: 0.85rem;
  color: var(--tm-text-muted);
}

.filter-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.filter-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.filter-label {
  min-width: 36px;
  font-size: 0.86rem;
  color: var(--tm-text-muted);
}

.filter-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.filter-pill {
  min-width: 44px;
  min-height: 44px;
  padding: 0 15px;
  border-radius: 999px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  font: inherit;
  font-size: 0.86rem;
  font-weight: 500;
  cursor: pointer;
  transition:
    border-color var(--tm-motion-duration),
    transform var(--tm-motion-duration);
}

.filter-pill:hover {
  border-color: var(--tm-amber);
}

.filter-pill[aria-pressed='true'] {
  background: var(--tm-amber);
  border-color: var(--tm-amber);
  color: var(--tm-ink);
  font-weight: 700;
}

.library-empty,
.filter-empty {
  padding: 28px 20px;
  text-align: center;
  border-radius: 8px;
  border: 1px dashed var(--tm-border);
  background: var(--tm-surface);
}

.filter-empty-text {
  margin: 0 0 14px;
  color: var(--tm-text-muted);
}

.reset-filter-btn {
  min-height: 44px;
  padding: 0 18px;
  border-radius: 6px;
  border: 1px solid var(--tm-amber);
  background: transparent;
  color: var(--tm-amber);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  transition: border-color var(--tm-motion-duration);
}

.reset-filter-btn:hover {
  background: var(--tm-amber);
  color: var(--tm-ink);
}

/* ---------- Open-Folder Dossier Cards ---------- */
.case-list {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.case-card {
  position: relative;
  padding-top: 16px;
  cursor: pointer;
  transition: transform var(--tm-motion-duration);
}

.case-card:hover {
  transform: translateY(-2px);
}

.folder-tab {
  width: 112px;
  height: 16px;
  margin-left: 16px;
  border: 1px solid var(--tm-border);
  border-bottom: 0;
  border-radius: 6px 6px 0 0;
  background: var(--tm-cork-elevated);
}

.case-card.selected .folder-tab {
  border-color: var(--tm-amber);
  background: color-mix(in srgb, var(--tm-amber) 18%, var(--tm-surface));
}

.folder-inner {
  display: grid;
  grid-template-columns: 168px minmax(0, 1fr);
  gap: 16px;
  padding: 16px;
  border-radius: 8px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
  box-shadow: var(--tm-shadow-paper);
  transition:
    border-color var(--tm-motion-duration),
    box-shadow var(--tm-motion-duration);
}

.case-card.selected .folder-inner {
  border-color: var(--tm-amber);
  background: color-mix(in srgb, var(--tm-amber) 7%, var(--tm-surface));
  box-shadow:
    var(--tm-shadow-paper),
    0 0 0 1px color-mix(in srgb, var(--tm-amber) 45%, transparent);
}

.case-card:has(.case-title-trigger:focus-visible) .folder-inner {
  outline: 2px solid var(--tm-amber);
  outline-offset: 2px;
}

.folder-thumb-wrap {
  position: relative;
  align-self: center;
}

.folder-thumb {
  position: relative;
  aspect-ratio: 4 / 3;
  padding: 5px;
  border-radius: 3px;
  background: var(--tm-parchment);
  box-shadow: var(--tm-shadow-polaroid);
  transform: rotate(-1.5deg);
  transition: transform var(--tm-motion-duration);
}

.case-card:hover .folder-thumb,
.case-card.selected .folder-thumb {
  transform: rotate(-0.4deg);
}

.thumb-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 2px;
}

.thumb-fallback {
  width: 100%;
  height: 100%;
  border-radius: 2px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  color: var(--tm-amber);
}

.fallback-code {
  font-size: 0.7rem;
  letter-spacing: 0.14em;
  color: var(--tm-paper);
}

/* Pure CSS Paperclip Accent (positions .tm-paperclip without adding a second loop) */
.card-paperclip {
  position: absolute;
  top: -12px;
  left: 10px;
  z-index: 3;
  width: 15px;
  height: 36px;
  border: 2px solid var(--tm-paper);
  border-radius: 9px;
  transform: rotate(-10deg);
  pointer-events: none;
  box-shadow: 0 2px 4px color-mix(in srgb, var(--tm-ink) 65%, transparent);
}

.card-paperclip::before {
  content: '';
  position: absolute;
  top: 4px;
  right: 2px;
  bottom: 6px;
  left: 2px;
  border: 1.5px solid var(--tm-text-muted);
  border-bottom: 0;
  border-radius: 6px 6px 0 0;
}

/* Masking Tape Mode Tag */
.card-tape {
  position: absolute;
  top: -8px;
  right: -6px;
  z-index: 3;
  padding: 3px 10px;
  background: var(--tm-tape);
  color: var(--tm-ink);
  font-size: 0.76rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  border-radius: 2px;
  transform: rotate(7deg);
  box-shadow: 0 2px 6px color-mix(in srgb, var(--tm-ink) 50%, transparent);
  pointer-events: none;
}

.folder-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.case-code {
  font-size: 0.76rem;
  letter-spacing: 0.14em;
  color: var(--tm-amber);
  font-weight: 600;
}

.case-title {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: clamp(1.18rem, 1.8vw, 1.38rem);
  line-height: 1.3;
}

.case-title-trigger {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--tm-paper);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.case-title-trigger:focus-visible {
  outline: none;
}

.card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.card-tag {
  padding: 2px 8px;
  border-radius: 4px;
  border: 1px solid var(--tm-border);
  background: var(--tm-surface);
  color: var(--tm-paper);
  font-size: 0.76rem;
}

.synopsis {
  margin: 0;
  color: var(--tm-text-muted);
  font-size: 0.9rem;
  line-height: 1.55;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.folder-foot {
  margin-top: auto;
  padding-top: 6px;
  border-top: 1px dashed var(--tm-border);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.card-metrics {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  color: var(--tm-paper);
  font-size: 0.82rem;
}

.metric-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.stars-group {
  gap: 2px;
}

.star-icon {
  color: var(--tm-text-muted);
}

.star-icon.filled {
  color: var(--tm-amber);
}

.dossier-stamp {
  padding: 2px 9px;
  border-radius: 3px;
  border: 1.5px solid var(--tm-border);
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  transform: rotate(-6deg);
}

.dossier-stamp.tone-active {
  border-color: var(--tm-crimson-text);
  color: var(--tm-crimson-text);
}

.dossier-stamp.tone-solved {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
}

.dossier-stamp.tone-pending {
  border-color: var(--tm-text-muted);
  color: var(--tm-text-muted);
}

/* ---------- Right Column: Torn-Paper Case Briefing ---------- */
.briefing-column {
  min-width: 0;
}

.briefing-placeholder {
  padding: 36px 24px;
  border-radius: 8px;
  background: var(--tm-parchment);
  color: var(--tm-ink);
  border: 1px solid var(--tm-parchment-edge);
  box-shadow: var(--tm-shadow-paper);
}

.briefing-placeholder-title {
  margin: 0 0 8px;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.25rem;
  font-weight: 700;
}

.briefing-placeholder-copy {
  margin: 0;
  color: var(--tm-parchment-muted);
}

.briefing-sheet {
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--tm-border);
  box-shadow: var(--tm-shadow-paper);
  background: var(--tm-parchment);
}

.briefing-banner {
  position: relative;
  height: 132px;
  overflow: hidden;
}

.briefing-banner-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 35%;
}

.briefing-banner-motif {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--tm-amber);
}

.briefing-banner-badge {
  position: absolute;
  top: 12px;
  left: 14px;
  padding: 4px 12px;
  border-radius: 4px;
  background: var(--tm-ink);
  border: 1px solid var(--tm-border);
  color: var(--tm-amber);
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: 0.1em;
}

.torn-edge-svg {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  display: block;
  width: 100%;
  height: 26px;
  pointer-events: none;
}

.torn-edge-shadow {
  fill: var(--tm-parchment-edge);
}

.torn-edge-paper {
  fill: var(--tm-parchment);
}

/* Parchment Briefing Content (flush with torn paper edge, no seam border) */
.briefing-body {
  padding: 14px 20px 18px;
  background-color: var(--tm-parchment);
  color: var(--tm-ink);
  border: 0;
  border-radius: 0;
  box-shadow: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.briefing-body :focus-visible,
.records-card :focus-visible {
  outline: 2px solid var(--tm-ink);
  outline-offset: 2px;
}

.briefing-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.briefing-title {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: clamp(1.5rem, 2.4vw, 1.9rem);
  color: var(--tm-ink);
  letter-spacing: 0.04em;
}

.briefing-stars {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--tm-parchment-muted);
}

.briefing-stars-label {
  margin-right: 4px;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--tm-parchment-muted);
}

.briefing-star-icon {
  color: var(--tm-parchment-muted);
}

.briefing-star-icon.filled {
  color: var(--tm-crimson-ink);
}

/* Vintage Double-Line Metadata Box (pairs with .tm-double-frame::after inner line) */
.briefing-meta-box {
  position: relative;
  margin: 0;
  padding: 8px 12px;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  border: 1.5px solid color-mix(in srgb, var(--tm-parchment-muted) 65%, transparent);
  border-radius: 2px;
  background: color-mix(in srgb, var(--tm-paper) 45%, var(--tm-parchment));
}

.meta-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 3px;
  padding: 4px 6px;
}

.meta-cell dt {
  font-size: 0.78rem;
  color: var(--tm-parchment-muted);
  letter-spacing: 0.08em;
}

.meta-cell dd {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 700;
  color: var(--tm-ink);
  word-break: break-word;
}

/* Synopsis & Section Subheads */
.briefing-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.briefing-subhead {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.02rem;
  font-weight: 700;
  color: var(--tm-crimson-ink);
  letter-spacing: 0.06em;
}

.briefing-synopsis {
  margin: 0;
  font-size: 0.96rem;
  line-height: 1.72;
  color: var(--tm-ink);
}

.briefing-history-stamp {
  margin: 0;
  align-self: flex-start;
  padding: 4px 10px;
  border: 1px solid var(--tm-crimson-ink);
  border-radius: 3px;
  color: var(--tm-crimson-ink);
  font-size: 0.84rem;
  font-weight: 700;
}

/* Taped Polaroid Character Strip */
.polaroid-strip {
  list-style: none;
  margin: 0;
  padding: 4px 0 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  gap: 12px;
}

.polaroid-card {
  position: relative;
  padding: 5px 5px 7px;
  background: var(--tm-paper);
  border: 1px solid var(--tm-parchment-edge);
  border-radius: 2px;
  box-shadow: var(--tm-shadow-polaroid);
  transition: transform var(--tm-motion-duration);
}

.polaroid-card.tilt-left {
  transform: rotate(-1.6deg);
}

.polaroid-card.tilt-right {
  transform: rotate(1.4deg);
}

.polaroid-card:hover {
  transform: rotate(0deg) translateY(-2px);
}

.polaroid-tape {
  position: absolute;
  top: -7px;
  left: 50%;
  width: 44px;
  height: 13px;
  background: var(--tm-tape);
  opacity: 0.92;
  transform: translateX(-50%) rotate(-4deg);
  pointer-events: none;
}

.polaroid-photo {
  aspect-ratio: 1 / 1;
  overflow: hidden;
  background: var(--tm-cork-elevated);
  border: 1px solid color-mix(in srgb, var(--tm-ink) 20%, transparent);
}

.polaroid-photo img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 20%;
}

.polaroid-silhouette {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--tm-parchment);
  background: linear-gradient(180deg, var(--tm-cork-elevated) 0%, var(--tm-ink) 100%);
}

.silhouette-initial {
  position: absolute;
  bottom: 8px;
  right: 8px;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 0.85rem;
  font-weight: 700;
  color: var(--tm-amber);
}

.polaroid-caption {
  padding-top: 7px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 2px;
}

.polaroid-name {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--tm-ink);
}

.polaroid-role {
  font-size: 0.76rem;
  color: var(--tm-parchment-muted);
}

.polaroid-empty {
  margin: 0;
  font-size: 0.88rem;
  color: var(--tm-parchment-muted);
}

/* Primary Briefing CTA */
.briefing-footer {
  padding-top: 6px;
  border-top: 1px solid var(--tm-parchment-edge);
}

.resume-topbar-btn {
  min-height: 44px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid var(--tm-amber);
  background: var(--tm-amber);
  color: var(--tm-ink);
  font-size: 0.84rem;
  font-weight: 700;
  cursor: pointer;
  transition:
    transform var(--tm-motion-duration),
    box-shadow var(--tm-motion-duration);
}

.resume-topbar-btn:hover {
  transform: translateY(-1px);
  box-shadow: var(--tm-shadow-polaroid);
}

.briefing-footer-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.briefing-footer-actions .briefing-cta {
  flex: 1;
}

.briefing-restart-btn {
  --el-button-bg-color: var(--tm-parchment-edge);
  --el-button-border-color: var(--tm-parchment-muted);
  --el-button-text-color: var(--tm-ink);
  --el-button-hover-bg-color: var(--tm-tape);
  --el-button-hover-border-color: var(--tm-ink);
  --el-button-hover-text-color: var(--tm-ink);
  color: var(--tm-ink);
  min-height: 44px;
  padding: 0 16px;
  font-weight: 600;
  border-radius: 5px;
}

.briefing-cta,
.briefing-cta.el-button--danger:not(.is-plain) {
  --el-button-bg-color: var(--tm-crimson-solid);
  --el-button-border-color: var(--tm-crimson-ink);
  --el-button-text-color: var(--tm-paper);
  --el-button-hover-bg-color: var(--tm-crimson-ink);
  --el-button-hover-border-color: var(--tm-ink);
  --el-button-hover-text-color: var(--tm-paper);
  --el-button-active-bg-color: var(--tm-ink);
  --el-button-active-border-color: var(--tm-ink);
  --el-button-active-text-color: var(--tm-paper);
  color: var(--tm-paper);
  width: 100%;
  min-height: 44px;
  font-size: 1rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  border-radius: 5px;
  box-shadow: var(--tm-shadow-paper);
}

/* ---------- Detective Career Archive Tab ---------- */
.records-board {
  padding: 24px;
  border-radius: 10px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork);
  box-shadow: var(--tm-shadow-paper);
}

.records-card {
  max-width: 860px;
  margin: 0 auto;
  padding: 24px;
  border-radius: 8px;
  background: var(--tm-parchment);
  color: var(--tm-ink);
  border: 1px solid var(--tm-parchment-edge);
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.records-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.records-eyebrow {
  margin: 0;
  font-size: 0.78rem;
  letter-spacing: 0.14em;
  color: var(--tm-parchment-muted);
}

.records-title {
  margin: 4px 0 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.55rem;
  color: var(--tm-ink);
}

.records-back-btn {
  min-height: 44px;
  padding: 0 16px;
  border-radius: 5px;
  border: 1px solid var(--tm-crimson-ink);
  background: var(--tm-crimson-solid);
  color: var(--tm-paper);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  transition: transform var(--tm-motion-duration);
}

.records-stats {
  position: relative;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  padding: 12px 14px;
  border: 1.5px solid color-mix(in srgb, var(--tm-parchment-muted) 65%, transparent);
  border-radius: 2px;
  background: color-mix(in srgb, var(--tm-paper) 50%, var(--tm-parchment));
}

.stat-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.stat-label {
  font-size: 0.8rem;
  color: var(--tm-parchment-muted);
}

.stat-value {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.28rem;
  color: var(--tm-ink);
}

.records-empty {
  padding: 20px;
  text-align: center;
  color: var(--tm-parchment-muted);
  border: 1px dashed var(--tm-parchment-edge);
  border-radius: 6px;
}

.records-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.record-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 6px;
  border: 1px solid var(--tm-parchment-edge);
  background: color-mix(in srgb, var(--tm-paper) 65%, var(--tm-parchment));
}

.record-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.record-case-title {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.05rem;
  color: var(--tm-ink);
}

.record-meta {
  font-size: 0.84rem;
  color: var(--tm-parchment-muted);
}

.record-score-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

.record-score {
  font-weight: 700;
  color: var(--tm-ink);
}

.record-rating-seal {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 32px;
  height: 32px;
  padding: 0 6px;
  border-radius: 50%;
  border: 2px solid var(--tm-crimson-ink);
  color: var(--tm-crimson-ink);
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-weight: 800;
}

/* ---------- Responsive Breakpoints ---------- */
@media (max-width: 1120px) {
  .briefing-meta-box {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 899px) {
  .dossier-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
  }

  .lobby-topbar {
    padding: 12px 14px;
  }

  .dossier-library {
    padding: 16px;
  }

  .briefing-body {
    padding: 16px 18px 20px;
  }

  .records-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 560px) {
  .folder-inner {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }

  .folder-thumb-wrap {
    max-width: 240px;
  }

  .briefing-banner {
    height: 148px;
  }

  .polaroid-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .case-card:hover,
  .folder-thumb,
  .case-card:hover .folder-thumb,
  .case-card.selected .folder-thumb,
  .polaroid-card.tilt-left,
  .polaroid-card.tilt-right,
  .polaroid-card:hover {
    transform: none;
  }
}
</style>
