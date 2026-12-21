<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { art, by, C, P, SAY, useNight } from './game'
import BoardIcon from './BoardIcon.vue'
import CaseText from './CaseText.vue'
import { useAudio } from '../composables/useAudio'
import { useBoardHover } from './boardHover'

const g = useNight()
const audio = useAudio()
const hover = useBoardHover()
const query = ref('')
const linked = ref(0)
const indexBox = ref<HTMLElement>()
const current = computed(() => (g.ids.includes(g.s.idx) ? g.s.idx : g.ids[0]))
const activeRows = computed(() => g.cards[current.value] || [])
const index = computed(() =>
  g.ids.filter((i) => {
    if (linked.value && !g.s.links[linked.value]?.includes(i)) return false
    const key = query.value.trim().toLowerCase()
    return [C[i], ...g.cards[i]].some((t) => t.toLowerCase().includes(key))
  }),
)

const contacts = [7, 6, 5, 4]
const statements = computed(() => {
  // A new statement supersedes the old one in the short list. The person file
  // keeps every earlier wording and source, including retracted statements.
  const records = contacts.map((p) => {
    const id = g.s.log
      .slice()
      .reverse()
      .find((k) => by(k).p === p)
    const a = id ? by(id) : undefined
    return {
      p,
      name: P[p],
      text: a?.v || a?.note || SAY[p - 4],
      order: id ? g.s.log.indexOf(id) : -1,
    }
  })
  return records.sort((a, b) => b.order - a.order)
})

const iconFor: Record<number, 'phone' | 'image' | 'audio' | 'mail'> = {
  1: 'image',
  3: 'image',
  4: 'audio',
  9: 'mail',
  12: 'mail',
  13: 'phone',
}

// Frame the object from its own room so its appearance matches the inspection.
const photos = [
  ['office', '50% 58%', 123],
  ['office', '89% 48%', 380],
  ['office', '52% 51%', 245],
  ['corridor', '55% 50%', 125],
  ['corridor', '58% 55%', 175],
  ['reference', '34% 64%', 210],
  ['reference', '66% 65%', 210],
  ['reference', '78% 66%', 210],
  ['reference', '82% 62%', 220],
  ['office', '70% 59%', 240],
  ['power', '52% 46%', 132],
  ['corridor', '48% 45%', 134],
  ['office', '75% 55%', 230],
  ['office', '20% 73%', 255],
] as const
const illustration = computed(() => {
  if (current.value === 13)
    return {
      backgroundImage: 'url(' + art('night/phone') + ')',
      backgroundPosition: 'center',
      backgroundSize: 'cover',
    }
  const [slug, pos, zoom] = photos[current.value] || photos[0]
  return {
    backgroundImage: 'url(' + art('night/' + slug) + ')',
    backgroundPosition: pos,
    backgroundSize: zoom + '%',
  }
})
const shownNote = computed(() => activeRows.value.at(-1) || '')

function choose(i: number) {
  g.s.idx = i
}
function selectFile(i: number) {
  choose(i)
  audio.playSfx('page')
  if (g.unreadReview(i)) detail()
}
function detail() {
  g.s.idx = current.value
  g.modal = 'file'
}
function inspectRecord(p: number) {
  g.person = p
  g.modal = 'people'
}
watch(index, (ids) => {
  if (ids.length && !ids.includes(current.value)) choose(ids[0])
})

function scrollSelection() {
  const list = indexBox.value
  const button = list?.querySelector<HTMLElement>('[aria-current]')
  if (!list || !button) return
  const top = button.offsetTop,
    bottom = top + button.offsetHeight
  if (top < list.scrollTop || bottom > list.scrollTop + list.clientHeight) list.scrollTop = top
}
watch(current, () => nextTick(scrollSelection), { immediate: true })
</script>

<template>
  <div class="reader">
    <div class="index-zone file-rail">
      <label class="archive-head"
        ><BoardIcon name="search" />
        <input v-model="query" type="search" placeholder="搜索线索" aria-label="搜索线索" />
      </label>
      <div ref="indexBox" class="paper-list" aria-label="卷宗目录">
        <button
          v-for="i in index"
          :key="i"
          class="paper-row"
          :data-testid="'board-card-' + i"
          :aria-current="current === i ? 'page' : undefined"
          type="button"
          @click="selectFile(i)"
        >
          <BoardIcon :name="iconFor[i] || 'book'" />{{ C[i] }}
          <strong v-if="g.unreadReview(i)" class="updated">有更新</strong>
        </button>
        <p v-if="!index.length" class="empty">
          {{ linked && !query ? '尚未归档到这个人名下。' : '没有找到对应线索。' }}
        </p>
      </div>
      <label class="archive-filter">
        <select
          v-model="linked"
          aria-label="按已关联的人物筛选卷宗"
          @pointerdown.left="audio.playSfx('page')"
        >
          <option :value="0">全部卷宗 · {{ g.ids.length }}</option>
          <option v-for="p in contacts" :key="p" :value="p">
            {{ P[p] }} · {{ g.s.links[p]?.length || 0 }}
          </option>
        </select>
      </label>
    </div>

    <article class="file-sheet" v-if="current !== undefined" aria-live="polite">
      <button
        type="button"
        class="full-sheet"
        :aria-label="'查看' + C[current] + '完整卷宗'"
        @click="detail"
      >
        <h3>{{ C[current] }}</h3>
        <span class="sheet-body">
          <span class="taped-photo"><span :style="illustration"></span></span>
          <span class="record-text" :key="current">
            <CaseText :text="activeRows[0]" />
            <b v-if="g.reviewFor(current, shownNote)" class="review-title">补充核查</b>
            <CaseText v-if="activeRows.length > 1" class="latest" :text="shownNote" />
          </span>
        </span>
        <span class="open-detail"
          ><BoardIcon name="expand" />查看全部{{
            activeRows.length > 1 ? ' · ' + activeRows.length + ' 条' : ''
          }}</span
        >
      </button>
    </article>

    <section class="file-rail testimony-rail" aria-label="证词记录">
      <div class="archive-head"><BoardIcon name="book" />证词记录</div>
      <div class="paper-list">
        <button
          type="button"
          class="testimony"
          v-on="hover"
          v-for="st in statements"
          :key="st.p"
          :aria-label="'查看' + st.name + '的证词'"
          @click="inspectRecord(st.p)"
        >
          <b>{{ st.name }}</b>
          <CaseText :text="st.text" />
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.reader {
  --reader-height: clamp(322px, 28vw, 438px);
  display: grid;
  grid-template-columns: 1.05fr 2.42fr 1.07fr;
  align-items: stretch;
  gap: clamp(12px, 1.6vw, 24px);
  font-size: clamp(14px, 1.25vw, 19px);
  padding: 0.4em 0;
}
.reader :is(select, input, button) {
  background: none;
  border: 0;
  font: inherit;
  color: inherit;
  letter-spacing: 0.03em;
  padding: 0;
}
.reader :is(select, input, button):focus-visible {
  outline: 2px solid #efbb69;
  outline-offset: -2px;
}
.file-rail,
.file-sheet {
  min-width: 0;
  height: var(--reader-height);
}
.file-rail {
  display: flex;
  flex-direction: column;
  background: #0e1116d6;
  border: 1px solid var(--dimline);
  box-shadow:
    0 5px 10px #0004,
    inset 0 1px #fbdfae0a;
  border-radius: 5px;
}
.archive-head,
.archive-filter {
  display: flex;
  align-items: center;
  gap: 0.6em;
  flex-shrink: 0;
  margin: 0 0.62em;
}
.archive-head {
  padding: 0.58em 0;
  font-weight: 600;
  font-size: 1.09em;
  border-bottom: 1px solid var(--dimline);
}
.archive-head input {
  width: 0;
  flex: 1;
  padding: 0.12em 0.2em;
}
.archive-head input::placeholder {
  opacity: 1;
  color: #e6dac0;
}
.reader svg {
  flex-shrink: 0;
}
.paper-list {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-color: #8a7659 transparent;
  scrollbar-width: thin;
  padding: 0.72em 0.55em;
}
.paper-list .paper-row {
  display: flex;
  align-items: center;
  gap: 0.7em;
  width: 100%;
  padding: 0.52em 0.65em;
  border: 1px solid #ae9f8044;
  border-radius: 4px;
  font-size: 0.94em;
  background: linear-gradient(115deg, #f0f4ff08, #fff1d704);
  text-align: left;
  transition:
    background-color var(--tm-motion-duration),
    border-color var(--tm-motion-duration);
}
.updated {
  color: #ffcf80;
  font-size: 0.8em;
  margin-left: auto;
  white-space: nowrap;
}
.review-title {
  color: #854917;
  font-size: 0.85em;
}
.review-title + .latest {
  margin-top: 0;
}
.paper-row + .paper-row {
  margin-top: 0.49em;
}
.reader .paper-row:is([aria-current], :hover) {
  border-color: #eca541;
  background-color: #a86e2127;
  color: #ffe5b8;
  box-shadow:
    0 0 10px #d6831523,
    inset 0 0 0 0.5px #df9e42;
}
.empty {
  font-size: 0.9em;
  color: #c7bba8;
  margin: 0.4em;
}
.archive-filter {
  padding: 0.4em 0;
  border-top: 1px solid var(--dimline);
}
.archive-filter select {
  font-size: 0.88em;
  width: 100%;
  cursor: pointer;
  min-height: 2em;
}
.archive-filter option {
  color: #ecdcbc;
  background: #14171b;
}
.file-sheet {
  position: relative;
  isolation: isolate;
}
.file-sheet::before,
.file-sheet::after,
.reader .full-sheet {
  background: var(--paper-fill);
  border: 1px solid #b29c71;
  border-radius: 3px 7px 4px 6px;
  box-shadow:
    inset 1px 0 1.25em #90613870,
    0 5px 13px #000a;
}
.file-sheet::before,
.file-sheet::after {
  content: '';
  position: absolute;
  inset: 0.04em 0.38em;
  transform: rotate(1.7deg);
  filter: brightness(0.81) sepia(0.18);
  z-index: -2;
}
.file-sheet::after {
  transform: rotate(-1.8deg);
  filter: brightness(0.92);
  z-index: -1;
}
.reader .full-sheet {
  color: #27190f;
  text-align: left;
  display: flex;
  gap: 0.8em;
  flex-direction: column;
  position: absolute;
  inset: 2% 0;
  padding: 0.84em 1.02em 0.56em;
  line-height: 1.65;
}
.reader .full-sheet:focus-visible {
  outline-color: #893916;
}
.full-sheet h3 {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 0.6em;
  font-size: clamp(19px, 1.78vw, 27px);
  font-weight: 700;
  letter-spacing: 0.075em;
  line-height: 1.25;
}
.full-sheet h3::after,
.full-sheet h3::before {
  content: '';
  height: 1px;
  background: #613e2288;
  flex: 1;
}
.sheet-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 43% 1fr;
  gap: 1em;
}
.taped-photo {
  position: relative;
  display: block;
  padding: 0.46em;
  background: #efe0c4;
  box-shadow:
    0 3px 5px #3d240c80,
    0 0 1px #6d4522,
    inset 0 0 1em #90633859;
  transform: rotate(-1.8deg);
}
.taped-photo::before {
  content: '';
  position: absolute;
  z-index: 1;
  width: 46%;
  height: 1.15em;
  left: 26%;
  top: -0.44em;
  transform: rotate(-4deg);
  background: linear-gradient(25deg, #9c7f4fa6, #d4bb8dbc);
  box-shadow: 0 1px #35201142;
}
.taped-photo span {
  display: block;
  height: 100%;
  background-repeat: no-repeat;
  background-color: #241f1d;
  filter: sepia(0.3) saturate(0.85);
  box-shadow: inset 0 0 0 1px #0004;
}
.record-text {
  border-left: 1px solid #553a2061;
  padding-left: 0.8em;
  margin-block: 0.34em;
  font-size: clamp(15px, 1.3vw, 19px);
  font-weight: 400;
  height: fit-content;
  align-self: center;
}
.record-text > span {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 6;
  overflow: hidden;
}
.record-text:has(.latest) > span {
  -webkit-line-clamp: 3;
}
.latest {
  margin-top: 0.6em;
  padding-top: 0.5em;
  border-top: 1px solid #7a542f66;
}
.reader .open-detail {
  display: flex;
  align-items: center;
  gap: 0.4em;
  color: #62411d;
  align-self: end;
  font-size: 0.86em;
  min-height: 1.44em;
}
.full-sheet:hover .open-detail {
  color: #94220e;
  text-decoration: underline;
}
.paper-list .testimony {
  display: block;
  font-size: 0.94em;
  background:
    linear-gradient(135deg, #2a2f36de, #20242be0),
    var(--board-texture) 17% 65% / 155% 220%;
  border: 1px solid #9583694d;
  padding: 0.72em;
  border-radius: 3px 5px 6px 2px;
  width: 100%;
  text-align: left;
  line-height: 1.65;
  box-shadow: 0 4px 6px #0005;
}
.testimony + .testimony {
  margin-top: 0.85em;
}
.testimony:hover {
  border-color: #dca756;
}
.testimony b {
  display: inline-block;
  background: #dbc8a4;
  padding: 0 0.56em;
  color: #261a10;
  letter-spacing: 0.09em;
  transform: rotate(-2deg);
  border-radius: 2px;
  box-shadow: 0 1px 3px #0007;
}
.testimony span {
  margin-top: 0.5em;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
@media (max-width: 980px) {
  .reader {
    --reader-height: 318px;
    grid-template-columns: minmax(154px, 0.98fr) minmax(315px, 2.4fr) minmax(158px, 1.05fr);
  }
  .reader .full-sheet {
    padding: 0.86em;
    gap: 0.75em;
  }
  .record-text {
    font-size: 14px;
  }
  .sheet-body {
    grid-template-columns: 37% 1fr;
    gap: 0.6em;
  }
}
@media (max-width: 760px) {
  .reader {
    grid-template-columns: 1fr;
    gap: 19px;
  }
  .index-zone {
    height: auto;
    display: grid;
    grid-template-columns: 1fr max-content;
  }
  .index-zone .paper-list {
    grid-row: 2;
    grid-column: span 2;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    max-height: 7em;
    gap: 0.46em;
  }
  .index-zone .paper-row {
    width: auto;
    margin: 0;
    gap: 0.4em;
  }
  .archive-filter {
    border: none;
  }
  .archive-filter select {
    min-width: 7.4em;
  }
  .file-sheet {
    height: 300px;
  }
  .reader .full-sheet {
    inset: 1.8% 0.42em;
  }
  .testimony-rail {
    height: 181px;
  }
  .testimony-rail .paper-list {
    display: flex;
    flex-direction: row;
    gap: 0.8em;
    overflow: auto;
  }
  .paper-list .testimony {
    width: 48%;
    flex-shrink: 0;
    padding: 0.44em 0.7em;
  }
  .testimony + .testimony {
    margin-top: 0;
  }
  .testimony span {
    margin-top: 0.27em;
  }
}
@media (max-width: 405px) {
  .paper-list .testimony {
    width: 72%;
  }
  .reader .full-sheet {
    inset: 1.8% 0.25em;
    padding: 0.74em;
  }
  .sheet-body {
    grid-template-columns: 31% 1fr;
  }
}
</style>
