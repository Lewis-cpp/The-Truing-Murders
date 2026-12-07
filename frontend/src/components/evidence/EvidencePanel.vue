<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElTag } from 'element-plus'
import { portraitFor } from '../../assets/stageManifest'
import {
  ALL_CLUES_FILTER,
  classifyClues,
  evidenceConflictLabels,
  filterCluesByCharacter,
  type CharacterFilterItem,
} from '../../composables/clueFilter'
import { useGameStore } from '../../stores/game'
import type { EvidenceView } from '../../api/types'

const props = withDefaults(
  defineProps<{
    presentable?: boolean
    activeNpcId?: string | null
    busy?: boolean
    canPresent?: boolean
    presentedIds?: readonly string[]
    /** Three-column board layout: clue sidebar, evidence detail, testimony sidebar. */
    board?: boolean
  }>(),
  {
    presentable: false,
    activeNpcId: null,
    busy: false,
    canPresent: true,
    presentedIds: () => [],
    board: false,
  },
)

const emit = defineEmits<{
  present: [evidenceId: string]
  select: [evidenceId: string]
}>()

const game = useGameStore()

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

const selectedFilter = ref<string>(ALL_CLUES_FILTER)
const selectedId = ref<string | null>(null)
const detailEl = ref<HTMLElement | null>(null)
const failedAvatars = reactive<Record<string, boolean>>({})

const allEvidence = computed(() => game.view?.evidence ?? [])
const nodes = computed(() => game.view?.relationships.nodes ?? [])
const npcs = computed(() => game.view?.npcs ?? [])
const presentedSet = computed(() => new Set(props.presentedIds))

const classification = computed(() => classifyClues(allEvidence.value, nodes.value, npcs.value))

const filteredEvidence = computed(() =>
  filterCluesByCharacter(allEvidence.value, selectedFilter.value, classification.value),
)

const selected = computed<EvidenceView | null>(() => {
  const list = filteredEvidence.value
  if (!list.length) return null
  return list.find((item) => item.evidence_id === selectedId.value) ?? list[0]
})

const selectedIndex = computed(() => {
  if (!selected.value) return -1
  return filteredEvidence.value.findIndex(
    (item) => item.evidence_id === selected.value?.evidence_id,
  )
})

const canStep = computed(() => filteredEvidence.value.length > 1)

const isSelectedPresented = computed(() =>
  selected.value ? presentedSet.value.has(selected.value.evidence_id) : false,
)

const selectedConflicts = computed(() => {
  if (!selected.value) return []
  return evidenceConflictLabels(
    selected.value,
    game.view?.known_information ?? [],
    game.view?.timeline.items ?? [],
    allEvidence.value,
  )
})

const filterLookup = computed(
  () => new Map(classification.value.filters.map((entry) => [entry.id, entry])),
)

const selectedRelationBadge = computed(() => {
  if (!selected.value) return ''
  const matchedIds = classification.value.charactersByEvidence[selected.value.evidence_id] ?? []
  const names = matchedIds
    .map((id) => filterLookup.value.get(id)?.name)
    .filter((name): name is string => Boolean(name))
  if (names.length === 0) return KIND_LABELS[selected.value.kind] ?? '卷宗线索'
  if (names.length === 1) return `${names[0]}相关`
  if (names.length === 2) return `${names[0]} · ${names[1]}`
  return `${names[0]} 等相关`
})

watch(
  () => game.view?.session.session_id,
  () => {
    selectedFilter.value = ALL_CLUES_FILTER
    selectedId.value = null
  },
)

watch(filteredEvidence, (list) => {
  if (!list.length) {
    selectedId.value = null
    return
  }
  if (!list.some((item) => item.evidence_id === selectedId.value)) {
    selectedId.value = list[0].evidence_id
  }
})

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind
}

function credibilityLabel(credibility: string): string {
  return CREDIBILITY_LABELS[credibility] ?? credibility
}

function selectItem(item: EvidenceView) {
  selectedId.value = item.evidence_id
  emit('select', item.evidence_id)
}

function selectFilter(filterId: string) {
  selectedFilter.value = filterId
  const nextList = filterCluesByCharacter(allEvidence.value, filterId, classification.value)
  selectedId.value = nextList[0]?.evidence_id ?? null
  if (selectedId.value) emit('select', selectedId.value)
}

function step(delta: -1 | 1) {
  const list = filteredEvidence.value
  if (list.length <= 1) return
  const current = selectedIndex.value >= 0 ? selectedIndex.value : 0
  const next = list[(current + delta + list.length) % list.length]
  selectItem(next)
}

function onKeyNav(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    step(-1)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    step(1)
  }
}

function handlePresent() {
  if (!selected.value || props.busy || !props.canPresent || isSelectedPresented.value) return
  emit('present', selected.value.evidence_id)
}

function avatarFor(char: CharacterFilterItem): string | null {
  if (char.kind === 'all') return null
  const caseId = game.view?.session.case_id
  if (!caseId) return null
  const key = `${caseId}:${char.id}`
  if (failedAvatars[key]) return null
  return portraitFor(caseId, char.id, char.displayState ?? 'CALM')
}

function markAvatarFailed(charId: string) {
  const caseId = game.view?.session.case_id ?? 'unknown'
  failedAvatars[`${caseId}:${charId}`] = true
}
</script>

<template>
  <div
    class="clue-workbench"
    :class="{ 'is-presentable': presentable, 'is-board': props.board }"
    @keydown="onKeyNav"
  >
    <!-- Top tier: Warm parchment showcase card with < / > navigation -->
    <section class="showcase-tier" aria-label="当前证物卷宗">
      <div v-if="selected" class="showcase-stage">
        <button
          type="button"
          class="nav-arrow"
          data-testid="evidence-prev"
          aria-label="上一条证物"
          :disabled="!canStep"
          @click="step(-1)"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
            <path
              d="M15 6L9 12L15 18"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>

        <article
          ref="detailEl"
          data-testid="evidence-detail"
          class="parchment-card tm-parchment-card"
          tabindex="0"
          :aria-label="`证物详情 ${selected.evidence_id} ${selected.name}，可使用左右方向键切换`"
        >
          <header class="card-head">
            <span class="tape-tag">{{ selectedRelationBadge }}</span>
            <h3 class="card-title">{{ selected.name }}</h3>
            <div class="card-badges">
              <span class="kind-pill">
                {{ kindLabel(selected.kind) }} · {{ selected.evidence_id }}
              </span>
              <span v-if="selected.key_badge" class="key-pill" data-testid="evidence-key-badge">
                <svg
                  viewBox="0 0 24 24"
                  width="13"
                  height="13"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path
                    d="M12 2.5l2.9 5.9 6.5.95-4.7 4.58 1.1 6.47L12 17.35 6.2 20.4l1.1-6.47-4.7-4.58 6.5-.95L12 2.5z"
                  />
                </svg>
                关键证物
              </span>
            </div>
          </header>

          <div class="card-body">
            <div class="specimen-plate" :data-kind="selected.kind">
              <div class="specimen-head">
                <span class="specimen-code">{{ selected.evidence_id }}</span>
                <span class="specimen-cred" :data-credibility="selected.credibility">
                  {{ credibilityLabel(selected.credibility) }}
                </span>
              </div>
              <div class="specimen-art" aria-hidden="true">
                <svg
                  v-if="selected.kind === 'DIGITAL'"
                  viewBox="0 0 48 48"
                  width="44"
                  height="44"
                  fill="none"
                >
                  <rect
                    x="6"
                    y="8"
                    width="36"
                    height="24"
                    rx="3"
                    stroke="currentColor"
                    stroke-width="2"
                  />
                  <path
                    d="M12 16h12M12 22h22M12 27h8M18 36h12M24 32v4"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
                <svg
                  v-else-if="selected.kind === 'PHYSICAL'"
                  viewBox="0 0 48 48"
                  width="44"
                  height="44"
                  fill="none"
                >
                  <path
                    d="M14 14h20l4 8v16a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V22l4-8z"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M18 14v-2a6 6 0 0 1 12 0v2M17 26h14"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
                <svg
                  v-else-if="selected.kind === 'TESTIMONY'"
                  viewBox="0 0 48 48"
                  width="44"
                  height="44"
                  fill="none"
                >
                  <path
                    d="M8 12a4 4 0 0 1 4-4h24a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H20l-8 6v-6h0a4 4 0 0 1-4-4V12z"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M16 18h16M16 24h10"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
                <svg v-else viewBox="0 0 48 48" width="44" height="44" fill="none">
                  <path
                    d="M13 8h15l9 9v23a2 2 0 0 1-2 2H13a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M28 8v9h9M17 24h14M17 30h14M17 36h9"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
              </div>
              <p class="specimen-meta">
                {{ kindLabel(selected.kind) }} // {{ selected.source.label }}
              </p>
            </div>

            <div class="card-copy">
              <p class="card-content">{{ selected.content }}</p>

              <div
                v-if="selectedConflicts.length"
                class="conflict-callout"
                data-testid="evidence-conflict-callout"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  class="conflict-icon"
                  aria-hidden="true"
                >
                  <path
                    d="M12 3.5L21 19.5H3L12 3.5Z"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M12 9.5V13.5M12 16.5H12.01"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
                <ul class="conflict-list">
                  <li v-for="label in selectedConflicts" :key="label">{{ label }}</li>
                </ul>
              </div>
            </div>
          </div>

          <footer class="card-foot">
            <div class="card-source">
              <span>来源：{{ selected.source.label }}</span>
              <span class="card-counter" title="当前证物序号">
                {{ selectedIndex + 1 }} / {{ filteredEvidence.length }}
              </span>
            </div>

            <button
              v-if="presentable"
              type="button"
              class="present-cta"
              :class="{ 'is-presented': isSelectedPresented }"
              data-testid="clue-present-btn"
              :disabled="busy || !canPresent || isSelectedPresented"
              @click="handlePresent"
            >
              <template v-if="isSelectedPresented">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                  <path
                    d="M5 12.5L9.5 17L19 7.5"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                <span>已出示</span>
              </template>
              <template v-else>
                <span>出示此证物</span>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                  <path
                    d="M5 12H19M13 6L19 12L13 18"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </template>
            </button>
          </footer>
        </article>

        <button
          type="button"
          class="nav-arrow"
          data-testid="evidence-next"
          aria-label="下一条证物"
          :disabled="!canStep"
          @click="step(1)"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
            <path
              d="M9 6L15 12L9 18"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </div>

      <div v-else class="empty-showcase" data-testid="evidence-empty">
        <svg viewBox="0 0 48 48" width="36" height="36" fill="none" aria-hidden="true">
          <path
            d="M8 14a3 3 0 0 1 3-3h10l4 4h12a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V14z"
            stroke="currentColor"
            stroke-width="2"
            stroke-linejoin="round"
          />
          <path d="M18 26h12" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
        <p v-if="!allEvidence.length">尚未取得证据，请先勘查现场或讯问嫌疑人。</p>
        <template v-else>
          <p>当前人物筛选下暂无关联证物。</p>
          <button
            type="button"
            class="reset-filter-btn"
            data-testid="evidence-reset-filter"
            @click="selectFilter(ALL_CLUES_FILTER)"
          >
            查看全部证物
          </button>
        </template>
      </div>
    </section>

    <!-- Middle tier: Dark 5-column thumbnail grid ("线索搜索栏") -->
    <section class="grid-tier" aria-label="线索搜索栏" data-testid="evidence-clue-sidebar">
      <div class="grid-tab-row">
        <span class="grid-tab">线索搜索栏</span>
        <span class="grid-count">{{ filteredEvidence.length }} / {{ allEvidence.length }}</span>
      </div>

      <div class="grid-shelf">
        <ul v-if="filteredEvidence.length" data-testid="evidence-list" class="clue-grid">
          <li v-for="item in filteredEvidence" :key="item.evidence_id" class="clue-cell">
            <button
              type="button"
              class="clue-slot"
              :class="{
                'is-selected': selected?.evidence_id === item.evidence_id,
                'is-presented': presentable && presentedSet.has(item.evidence_id),
              }"
              :data-testid="`evidence-${item.evidence_id}`"
              :aria-pressed="selected?.evidence_id === item.evidence_id"
              @click="selectItem(item)"
            >
              <span class="slot-top">
                <span class="slot-id">{{ item.evidence_id }}</span>
                <span class="slot-markers">
                  <span
                    v-if="item.key_badge"
                    class="slot-key"
                    title="关键证物"
                    data-testid="slot-key-icon"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="12"
                      height="12"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path
                        d="M12 2.5l2.9 5.9 6.5.95-4.7 4.58 1.1 6.47L12 17.35 6.2 20.4l1.1-6.47-4.7-4.58 6.5-.95L12 2.5z"
                      />
                    </svg>
                    <span class="sr-only">关键证物</span>
                  </span>
                  <span
                    v-if="item.known_conflicts.length"
                    class="slot-conflict"
                    title="存在已知矛盾"
                    data-testid="slot-conflict-dot"
                  >
                    <span class="sr-only">存在矛盾</span>
                  </span>
                  <span
                    v-if="presentable && presentedSet.has(item.evidence_id)"
                    class="slot-presented"
                    title="已向当前对象出示"
                    data-testid="slot-presented-badge"
                  >
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" aria-hidden="true">
                      <path
                        d="M5 12.5L9.5 17L19 7.5"
                        stroke="currentColor"
                        stroke-width="2.4"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                    <span class="sr-only">已出示</span>
                  </span>
                </span>
              </span>

              <span class="slot-icon" aria-hidden="true">
                <svg
                  v-if="item.kind === 'DIGITAL'"
                  viewBox="0 0 24 24"
                  width="24"
                  height="24"
                  fill="none"
                >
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
                <svg
                  v-else-if="item.kind === 'PHYSICAL'"
                  viewBox="0 0 24 24"
                  width="24"
                  height="24"
                  fill="none"
                >
                  <path
                    d="M7 7h10l2 4v8a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19v-8l2-4z"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M9 7V6a3 3 0 0 1 6 0v1"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linecap="round"
                  />
                </svg>
                <svg
                  v-else-if="item.kind === 'TESTIMONY'"
                  viewBox="0 0 24 24"
                  width="24"
                  height="24"
                  fill="none"
                >
                  <path
                    d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-4 3v-3H6a2 2 0 0 1-2-2V6z"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linejoin="round"
                  />
                </svg>
                <svg v-else viewBox="0 0 24 24" width="24" height="24" fill="none">
                  <path
                    d="M6.5 4h7.5l4.5 4.5V19a1.5 1.5 0 0 1-1.5 1.5h-10.5A1.5 1.5 0 0 1 5 19V5.5A1.5 1.5 0 0 1 6.5 4z"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M14 4v4.5h4.5M8.5 12.5h7M8.5 16h5"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linecap="round"
                  />
                </svg>
              </span>

              <span class="slot-name">{{ item.name }}</span>
            </button>
          </li>
        </ul>
        <ul v-else data-testid="evidence-list" class="clue-grid clue-grid-empty">
          <li class="slot-empty-hint">暂无可展示的线索缩略项</li>
        </ul>
      </div>
    </section>

    <!-- Bottom tier: Character polaroid filter strip -->
    <section
      class="character-strip"
      role="group"
      aria-label="按人物筛选证物"
      data-testid="clue-character-strip"
    >
      <button
        v-for="char in classification.filters"
        :key="char.id"
        type="button"
        class="polaroid-filter"
        :class="{
          'is-selected': selectedFilter === char.id,
          'is-victim': char.kind === 'victim',
          'is-active-npc': activeNpcId === char.id,
        }"
        :data-testid="`clue-filter-${char.id}`"
        :aria-pressed="selectedFilter === char.id"
        @click="selectFilter(char.id)"
      >
        <span
          v-if="char.roleLabel"
          class="polaroid-ribbon"
          :class="char.kind === 'victim' ? 'ribbon-victim' : 'ribbon-suspect'"
        >
          {{ char.roleLabel }}
        </span>

        <span class="polaroid-count">{{ char.count }}<span class="sr-only"> 条线索</span></span>

        <span class="polaroid-photo" aria-hidden="true">
          <svg
            v-if="char.kind === 'all'"
            viewBox="0 0 36 36"
            width="30"
            height="30"
            fill="currentColor"
            class="silhouette"
          >
            <circle cx="18" cy="12" r="4.5" />
            <path d="M10.5 27c0-4.1 3.4-7 7.5-7s7.5 2.9 7.5 7H10.5z" />
            <circle cx="8.5" cy="15" r="3" opacity="0.65" />
            <path
              d="M3.5 27c0-2.8 2.1-5 5-5 1.1 0 2.1.3 2.9.9-1.4 1.2-2.2 2.6-2.4 4.1H3.5z"
              opacity="0.65"
            />
            <circle cx="27.5" cy="15" r="3" opacity="0.65" />
            <path
              d="M27 27c-.2-1.5-1-2.9-2.4-4.1.8-.6 1.8-.9 2.9-.9 2.9 0 5 2.2 5 5H27z"
              opacity="0.65"
            />
          </svg>
          <img
            v-else-if="avatarFor(char)"
            :src="avatarFor(char)!"
            alt=""
            decoding="async"
            @error="markAvatarFailed(char.id)"
          />
          <svg
            v-else
            viewBox="0 0 36 36"
            width="30"
            height="30"
            fill="currentColor"
            class="silhouette"
          >
            <circle cx="18" cy="13" r="5.5" />
            <path d="M7.5 30c0-5.4 4.7-9.2 10.5-9.2S28.5 24.6 28.5 30H7.5z" />
          </svg>
        </span>

        <span class="polaroid-name">{{ char.name }}</span>
      </button>
    </section>

    <!-- Standalone DossierDrawer mode keeps the testimony log right beneath the clue workbench -->
    <section
      v-if="!presentable"
      class="testimony-log"
      aria-label="证词记录"
      data-testid="testimony-log"
    >
      <header class="testimony-head">
        <h4>证词记录</h4>
        <span class="testimony-count">{{ game.view?.known_information.length ?? 0 }} 条</span>
      </header>
      <p v-if="!game.view?.known_information.length" class="testimony-empty">
        还没有记录任何证词。
      </p>
      <article
        v-for="info in game.view?.known_information"
        :key="info.information_ref.id"
        class="evidence testimony-item"
      >
        <h5>
          <span>{{ info.information_ref.id }} · 证词 · {{ info.source.label }}</span>
          <ElTag size="small" type="warning">未经核验</ElTag>
        </h5>
        <p>{{ info.content }}</p>
      </article>
    </section>
  </div>
</template>

<style scoped>
.clue-workbench {
  container-type: inline-size;
  display: grid;
  gap: 14px;
  min-width: 0;
}

/* Board layout: narrow clue sidebar, evidence detail centre, wider testimony sidebar. */
.clue-workbench.is-board {
  height: clamp(420px, 58vh, 540px);
  grid-template-columns: 220px minmax(0, 1fr) 320px;
  grid-template-rows: minmax(0, 1fr) auto;
  grid-template-areas:
    'clues detail testimony'
    'filters detail testimony';
  align-items: stretch;
}

.is-board .showcase-tier {
  grid-area: detail;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
}

.is-board .showcase-stage {
  flex: 1;
  min-height: 0;
  align-items: stretch;
}

.is-board .nav-arrow {
  align-self: center;
}

.is-board .parchment-card {
  box-sizing: border-box;
  height: 100%;
  grid-template-rows: auto minmax(0, 1fr) auto;
}

.is-board .card-body {
  align-items: stretch;
  min-height: 0;
}

.is-board .specimen-plate {
  align-self: stretch;
}

.is-board .empty-showcase {
  flex: 1;
  display: grid;
  place-content: center;
}

.is-board .grid-tier {
  grid-area: clues;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}

.is-board .character-strip {
  grid-area: filters;
  align-self: end;
  flex-wrap: wrap;
  overflow: visible;
  gap: 6px;
}

.is-board .testimony-log {
  grid-area: testimony;
  box-sizing: border-box;
  min-height: 0;
  height: 100%;
  overflow-y: auto;
  scrollbar-width: thin;
}

.is-board .clue-grid {
  grid-template-columns: minmax(0, 1fr);
}

.is-board .clue-slot {
  min-height: 46px;
  padding: 7px 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
}

.is-board .slot-icon {
  flex: 0 0 auto;
}

.is-board .slot-icon svg {
  width: 18px;
  height: 18px;
}

.is-board .slot-name {
  flex: 1;
  -webkit-line-clamp: 1;
}

.is-board .polaroid-filter {
  width: auto;
  min-height: 36px;
  padding: 4px 9px 4px 4px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: 999px;
  grid-template-rows: none;
  box-shadow: none;
}

.is-board .polaroid-ribbon {
  display: none;
}

.is-board .polaroid-photo {
  display: inline-grid;
  width: 24px;
  height: 24px;
  flex: 0 0 auto;
  order: 0;
  place-items: center;
  border-radius: 50%;
  overflow: hidden;
  background: var(--tm-cork);
}

.is-board .polaroid-photo img,
.is-board .polaroid-photo svg {
  width: 24px;
  height: 24px;
  object-fit: cover;
}

.is-board .polaroid-name {
  order: 1;
  font-size: 0.72rem;
  white-space: nowrap;
}

.is-board .polaroid-count {
  position: static;
  order: 2;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  font-size: 0.62rem;
}

@media (max-width: 1100px) {
  .clue-workbench.is-board {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto;
    grid-template-areas:
      'detail'
      'clues'
      'filters'
      'testimony';
  }

  .is-board .showcase-tier {
    position: static;
  }
}

/* ---------- Top tier: Parchment showcase ---------- */
.showcase-tier {
  min-width: 0;
}

.showcase-stage {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  isolation: isolate;
}

.nav-arrow {
  min-width: 44px;
  min-height: 44px;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    transform var(--tm-motion-duration),
    border-color var(--tm-motion-duration),
    opacity var(--tm-motion-duration);
}

.nav-arrow:hover:not(:disabled) {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
  transform: scale(1.04);
}

.nav-arrow:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.parchment-card {
  position: relative;
  background-color: var(--tm-parchment);
  color: var(--tm-ink);
  border: 1px solid var(--tm-parchment-edge);
  border-radius: 6px;
  padding: 16px 18px;
  box-shadow: var(--tm-shadow-paper);
  display: grid;
  gap: 12px;
  min-width: 0;
}

/* Layered aged folder page tucked behind the primary showcase card */
.parchment-card::before {
  content: '';
  position: absolute;
  inset: -4px 6px 4px -6px;
  z-index: -1;
  background: var(--tm-parchment-edge);
  border: 1px solid var(--tm-parchment-edge);
  border-radius: 6px;
  transform: rotate(-0.8deg);
  pointer-events: none;
}

.parchment-card:focus-visible {
  outline: 2px solid var(--tm-amber);
  outline-offset: 2px;
}

.parchment-card :focus-visible {
  outline: 2px solid var(--tm-ink);
  outline-offset: 2px;
}

.card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--tm-parchment-edge);
}

.tape-tag {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 3px;
  background: var(--tm-tape);
  color: var(--tm-ink);
  font-size: 0.8rem;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.card-title {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.25rem;
  line-height: 1.3;
  color: var(--tm-ink);
  flex: 1 1 160px;
  text-align: center;
  overflow-wrap: anywhere;
}

.card-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.kind-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border: 1px solid var(--tm-parchment-muted);
  border-radius: 999px;
  color: var(--tm-parchment-muted);
  font-size: 0.78rem;
  font-weight: 600;
  white-space: nowrap;
}

.key-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 1px solid var(--tm-crimson-ink);
  border-radius: 999px;
  color: var(--tm-crimson-ink);
  background: color-mix(in srgb, var(--tm-crimson-ink) 8%, var(--tm-parchment));
  font-size: 0.76rem;
  font-weight: 700;
  white-space: nowrap;
}

.card-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}

@container (min-width: 520px) {
  .card-body {
    grid-template-columns: minmax(150px, 38%) minmax(0, 1fr);
    gap: 16px;
  }
}

.specimen-plate {
  background: var(--tm-ink);
  color: var(--tm-paper);
  border: 2px solid var(--tm-parchment-edge);
  border-radius: 5px;
  padding: 10px 12px;
  display: grid;
  gap: 8px;
}

.specimen-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 0.75rem;
  border-bottom: 1px solid var(--tm-border);
  padding-bottom: 6px;
}

.specimen-code {
  color: var(--tm-amber);
  font-weight: 700;
  letter-spacing: 0.08em;
}

.specimen-cred {
  color: var(--tm-paper);
  padding: 1px 6px;
  border: 1px solid var(--tm-border);
  border-radius: 3px;
}

.specimen-cred[data-credibility='VERIFIED'] {
  border-color: var(--tm-amber);
  color: var(--tm-amber);
}

.specimen-cred[data-credibility='DISPUTED'],
.specimen-cred[data-credibility='REFUTED'] {
  border-color: var(--tm-crimson-text);
  color: var(--tm-crimson-text);
}

.specimen-art {
  display: grid;
  place-items: center;
  padding: 12px 0;
  color: var(--tm-parchment);
  background: radial-gradient(
    ellipse 70% 60% at 50% 50%,
    color-mix(in srgb, var(--tm-amber) 14%, transparent),
    transparent 75%
  );
}

.specimen-meta {
  margin: 0;
  font-size: 0.75rem;
  color: var(--tm-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-copy {
  display: grid;
  gap: 10px;
  min-width: 0;
}

.card-content {
  margin: 0;
  font-size: 0.96rem;
  line-height: 1.65;
  color: var(--tm-ink);
  overflow-wrap: anywhere;
}

.conflict-callout {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-left: 3px solid var(--tm-crimson-ink);
  border-radius: 4px;
  background: color-mix(in srgb, var(--tm-crimson-ink) 8%, var(--tm-parchment));
  color: var(--tm-crimson-ink);
  font-size: 0.85rem;
  font-weight: 600;
  line-height: 1.45;
}

.conflict-icon {
  flex-shrink: 0;
  margin-top: 2px;
}

.conflict-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 4px;
}

.card-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--tm-parchment-edge);
}

.card-source {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  font-size: 0.84rem;
  color: var(--tm-parchment-muted);
}

.card-counter {
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--tm-parchment-edge);
  font-size: 0.76rem;
}

.present-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 8px 18px;
  border-radius: 999px;
  border: 1px solid var(--tm-ink);
  background: var(--tm-amber);
  color: var(--tm-ink);
  font: inherit;
  font-size: 0.92rem;
  font-weight: 700;
  cursor: pointer;
  transition:
    transform var(--tm-motion-duration),
    box-shadow var(--tm-motion-duration),
    opacity var(--tm-motion-duration);
}

.present-cta:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: var(--tm-shadow-polaroid);
}

.present-cta:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.present-cta.is-presented {
  background: var(--tm-parchment-edge);
  color: var(--tm-parchment-muted);
  border-color: var(--tm-parchment-muted);
  opacity: 1;
}

.empty-showcase {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 24px 16px;
  border-radius: 6px;
  border: 1px dashed var(--tm-border);
  background: var(--tm-cork-elevated);
  color: var(--tm-text-muted);
  text-align: center;
}

.empty-showcase p {
  margin: 0;
  font-size: 0.92rem;
}

.reset-filter-btn {
  min-height: 44px;
  padding: 8px 16px;
  border-radius: 4px;
  border: 1px solid var(--tm-amber);
  background: var(--tm-surface);
  color: var(--tm-amber);
  font: inherit;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
}

/* ---------- Middle tier: Dark 5-column clue grid ---------- */
.grid-tier {
  display: grid;
  min-width: 0;
}

.grid-tab-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.grid-tab {
  display: inline-flex;
  align-items: center;
  padding: 5px 14px;
  border-radius: 6px 6px 0 0;
  border: 1px solid var(--tm-border);
  border-bottom: none;
  background: var(--tm-cork);
  color: var(--tm-paper);
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 0.95rem;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.grid-count {
  font-size: 0.78rem;
  color: var(--tm-text-muted);
}

.grid-shelf {
  background: var(--tm-cork);
  border: 1px solid var(--tm-border);
  border-radius: 0 6px 6px 6px;
  padding: 10px;
}

.clue-grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

@container (min-width: 380px) {
  .clue-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@container (min-width: 560px) {
  .clue-grid {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}

.clue-grid-empty {
  grid-template-columns: minmax(0, 1fr);
}

.slot-empty-hint {
  padding: 14px 8px;
  text-align: center;
  font-size: 0.85rem;
  color: var(--tm-text-muted);
}

.clue-cell {
  min-width: 0;
}

.clue-slot {
  width: 100%;
  min-height: 92px;
  padding: 8px;
  border-radius: 5px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  font: inherit;
  cursor: pointer;
  display: grid;
  grid-template-rows: auto 1fr auto;
  gap: 6px;
  text-align: center;
  transition:
    transform var(--tm-motion-duration),
    border-color var(--tm-motion-duration),
    box-shadow var(--tm-motion-duration);
}

.clue-slot:hover {
  border-color: var(--tm-amber);
  transform: translateY(-1px);
}

.clue-slot.is-selected {
  border-color: var(--tm-amber);
  box-shadow: 0 0 0 1px var(--tm-amber);
}

.slot-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.slot-id {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--tm-text-muted);
  letter-spacing: 0.04em;
}

.clue-slot.is-selected .slot-id {
  color: var(--tm-amber);
}

.slot-markers {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.slot-key {
  color: var(--tm-amber);
  display: inline-flex;
  align-items: center;
}

.slot-conflict {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--tm-crimson);
  display: inline-block;
}

.slot-presented {
  color: var(--tm-amber);
  display: inline-flex;
  align-items: center;
}

.slot-icon {
  display: grid;
  place-items: center;
  color: var(--tm-parchment);
  opacity: 0.9;
}

.clue-slot.is-selected .slot-icon {
  color: var(--tm-amber);
  opacity: 1;
}

.slot-name {
  font-size: 0.78rem;
  line-height: 1.25;
  color: var(--tm-paper);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

/* ---------- Bottom tier: Character polaroid filter strip ---------- */
.character-strip {
  display: flex;
  gap: 10px;
  overflow-x: auto;
  padding: 6px 2px 4px;
  scrollbar-width: thin;
}

.polaroid-filter {
  position: relative;
  flex: 0 0 auto;
  width: 78px;
  min-height: 96px;
  padding: 5px 5px 7px;
  border-radius: 4px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  font: inherit;
  cursor: pointer;
  display: grid;
  grid-template-rows: 1fr auto;
  gap: 5px;
  box-shadow: var(--tm-shadow-polaroid);
  transition:
    transform var(--tm-motion-duration),
    border-color var(--tm-motion-duration),
    box-shadow var(--tm-motion-duration);
}

.polaroid-filter:hover {
  border-color: var(--tm-amber);
  transform: translateY(-2px);
}

.polaroid-filter.is-selected {
  background: var(--tm-parchment);
  color: var(--tm-ink);
  border-color: var(--tm-amber);
  box-shadow: 0 0 0 2px var(--tm-amber);
}

.polaroid-filter.is-active-npc:not(.is-selected) {
  border-color: var(--tm-tape);
}

.polaroid-ribbon {
  position: absolute;
  top: -5px;
  left: -4px;
  z-index: 2;
  padding: 1px 5px;
  border-radius: 2px;
  font-size: 0.65rem;
  font-weight: 700;
  transform: rotate(-8deg);
  pointer-events: none;
}

.ribbon-victim {
  background: var(--tm-crimson-solid);
  color: var(--tm-paper);
}

.ribbon-suspect {
  background: var(--tm-tape);
  color: var(--tm-ink);
}

.polaroid-count {
  position: absolute;
  top: 3px;
  right: 3px;
  z-index: 2;
  min-width: 18px;
  height: 18px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--tm-ink);
  color: var(--tm-paper);
  border: 1px solid var(--tm-border);
  font-size: 0.7rem;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.polaroid-filter.is-selected .polaroid-count {
  background: var(--tm-amber);
  color: var(--tm-ink);
  border-color: var(--tm-ink);
}

.polaroid-photo {
  width: 100%;
  aspect-ratio: 1;
  border-radius: 2px;
  overflow: hidden;
  background: var(--tm-ink);
  color: var(--tm-text-muted);
  display: grid;
  place-items: center;
}

.polaroid-photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 18%;
}

.silhouette {
  color: var(--tm-text-muted);
}

.polaroid-name {
  font-size: 0.78rem;
  font-weight: 600;
  line-height: 1.2;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ---------- Standalone testimony record section ---------- */
.testimony-log {
  display: grid;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 6px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork);
}

.testimony-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.testimony-head h4 {
  margin: 0;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 0.95rem;
  color: var(--tm-paper);
}

.testimony-count,
.testimony-empty {
  margin: 0;
  font-size: 0.82rem;
  color: var(--tm-text-muted);
}

.testimony-item {
  padding: 10px 12px;
  border-radius: 4px;
  border: 1px solid var(--tm-border);
  background: var(--tm-cork-elevated);
}

.testimony-item h5 {
  margin: 0 0 4px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 0.86rem;
  color: var(--tm-paper);
}

.testimony-item p {
  margin: 0;
  font-size: 0.88rem;
  color: var(--tm-paper);
  overflow-wrap: anywhere;
}

@media (max-width: 520px) {
  .showcase-stage {
    gap: 6px;
  }

  .parchment-card {
    padding: 12px;
  }

  .card-title {
    font-size: 1.08rem;
    text-align: left;
  }
}

@media (prefers-reduced-motion: reduce) {
  .parchment-card::before,
  .polaroid-ribbon {
    transform: none;
  }
}
</style>
