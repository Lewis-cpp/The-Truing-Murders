<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import BoardArchive from './BoardArchive.vue'
import { useAudio } from '../composables/useAudio'
import BoardMap from './BoardMap.vue'
import { useBoardHover } from './boardHover'
import BoardIcon from './BoardIcon.vue'
import CaseText from './CaseText.vue'
import { P, art, by, portrait, roles, useNight } from './game'

defineOptions({ name: 'NightCaseBoard' })
const g = useNight()
const audio = useAudio()
const hover = useBoardHover()
const sections = ['现场', '卷宗', '人物', '时间线']
const current = ref(0)
const masthead = ref<HTMLElement>()
const witnesses = computed(() => g.s.log.map(by).filter((a) => a.w))

function jump(i: number) {
  document.getElementById('night-section-' + i)?.scrollIntoView({ block: 'start' })
}
function updateSection() {
  const baseline = (masthead.value?.offsetHeight || 54) + 36
  const last = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 3
  current.value = last
    ? 3
    : sections.reduce((active, _, i) => {
        const top = document.getElementById('night-section-' + i)?.getBoundingClientRect().top
        return top !== undefined && top <= baseline ? i : active
      }, 0)
}

onMounted(() => {
  updateSection()
  window.addEventListener('scroll', updateSection, { passive: true })
  window.addEventListener('resize', updateSection)
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', updateSection)
  window.removeEventListener('resize', updateSection)
})

function startInterview(p: number) {
  g.interview(p)
  audio.playSfx('interviewStart')
}
function timelineSource(time: string, id: string) {
  audio.playSfx('page')
  if (id && g.has(id)) {
    g.read(id)
    return
  }
  g.s.idx = time === '20:45' ? 2 : ['21:08', '21:18'].includes(time) ? 10 : 0
  g.modal = 'file'
}
function person(p: number) {
  g.person = p
  g.modal = 'people'
}
</script>

<template>
  <div
    class="board-wall"
    :style="{
      '--board-texture': 'url(' + art('paper_map') + ')',
      '--board-backdrop': 'url(' + art('night/corridor') + ')',
    }"
  >
    <main class="case-board" data-testid="murder-board">
      <header class="board-nav" ref="masthead">
        <button
          class="board-menu"
          type="button"
          aria-label="返回主菜单"
          title="返回主菜单"
          @click="g.open('menu')"
        >
          <BoardIcon name="menu" />
          <strong>停电之夜</strong>
        </button>
        <h1>案情板</h1>
        <nav aria-label="案情板分区">
          <button
            v-for="(label, i) in sections"
            :key="label"
            type="button"
            :aria-current="current === i ? 'location' : undefined"
            @click="jump(i)"
          >
            {{ label }}
          </button>
        </nav>
        <button type="button" class="board-hint" @click="g.modal = 'hint'">
          <BoardIcon name="lamp" />调查思路
        </button>
        <button
          type="button"
          class="board-settings"
          aria-label="音画设置"
          title="音画设置"
          @click="g.modal = 'settings'"
        >
          <BoardIcon name="settings" />
        </button>
      </header>
      <section id="night-section-0" data-testid="board-scenes">
        <div class="board-bar">
          <h2>现场勘查</h2>
          <button class="note-link" type="button" @click="g.modal = 'prologue'">
            <BoardIcon name="history" />回看序章
          </button>
        </div>
        <BoardMap />
      </section>

      <section id="night-section-1" data-testid="board-evidence">
        <div class="board-bar">
          <h2>证据卷宗</h2>
          <button class="note-link" type="button" @click="g.modal = 'log'">
            <BoardIcon name="book" />调查日志
          </button>
        </div>
        <BoardArchive />
      </section>

      <section id="night-section-2" data-testid="polaroid-board">
        <div class="board-bar">
          <h2>人物关系</h2>
          <button class="note-link" type="button" @click="person(8)">人物档案</button>
        </div>
        <div class="relations">
          <div class="strings" aria-hidden="true">
            <svg viewBox="0 0 1000 500" preserveAspectRatio="none">
              <path d="M238 118 767 390M234 390 763 118" stroke="#691c13" stroke-width="3.8" />
              <path d="M238 116 767 388M234 388 763 116" stroke="#e0543b" stroke-width="1.7" />
            </svg>
          </div>
          <div
            v-for="p in [7, 6, 5, 4]"
            :key="p"
            class="photo-sheet"
            :class="'photo-' + p"
            v-on="hover"
          >
            <i class="pin" aria-hidden="true"></i>
            <i class="pin thread-pin" aria-hidden="true"></i>
            <button
              type="button"
              class="portrait"
              :aria-label="'审讯' + P[p]"
              :data-testid="'board-talk-' + p"
              @click="startInterview(p)"
            >
              <img :src="portrait(p, g.mood(p))" :alt="P[p]" />
            </button>
            <button
              class="identity"
              :aria-label="'查看' + P[p] + '的人物档案'"
              type="button"
              @click="person(p)"
            >
              <strong>{{ P[p] }}</strong
              ><small>{{ roles[p - 4] }}</small>
            </button>
            <button
              class="question"
              type="button"
              @click="startInterview(p)"
              :aria-label="'开始审讯' + P[p]"
            >
              审讯
            </button>
          </div>
          <button
            class="photo-sheet deceased"
            v-on="hover"
            type="button"
            @click="person(8)"
            aria-label="查看陆衡的人物档案"
          >
            <i class="pin" aria-hidden="true"></i>
            <span class="victim-label">死者</span>
            <svg class="silhouette" viewBox="0 0 120 136" aria-hidden="true">
              <path
                d="M-5 145C-3 120 3 113 26 104L39 98L43 85Q36 79 35 69Q28 69 28 55L30 52C25 32 30 21 41 17L39 14L48 15Q59 6 78 16L86 15L84 18Q98 27 92 51L95 50Q98 62 89 69Q88 78 80 85L83 97L94 103C116 110 123 125 125 145Z"
              />
            </svg>
            <strong>陆衡</strong>
            <small>{{ roles[4] }}</small>
          </button>
        </div>
        <div v-if="witnesses.length" class="witnesses" aria-label="补充笔录">
          <span>补充笔录</span>
          <button
            v-for="a in witnesses"
            :key="a.id"
            type="button"
            :title="a.w"
            @click="g.read(a.id)"
          >
            {{ a.w.split('｜')[0] }}
          </button>
          <button v-if="g.has('echo')" type="button" @click="g.read('echo')">
            外楼值班员 · 补充
          </button>
        </div>
      </section>

      <section id="night-section-3">
        <div class="board-bar"><h2>时间线</h2></div>
        <ol class="event-trace">
          <li v-for="event in g.timeline" :key="event.time + '-' + event.id + '-' + event.text">
            <button
              type="button"
              class="event-line"
              @click="timelineSource(event.time, event.id)"
            >
              <i class="pin" aria-hidden="true"></i>
              <span class="event-time">{{ event.time }}</span>
              <CaseText :text="event.text" />
              <BoardIcon name="book" />
            </button>
          </li>
        </ol>
      </section>
      <footer>
        <button
          class="accuse"
          data-testid="open-accusation"
          type="button"
          @click="g.s.seenVote || g.has('parting') ? g.open('vote') : (g.modal = 'voteIntro')"
        >
          发起指控
        </button>
        <button class="note-link" type="button" @click="jump(0)">回到现场 ↑</button>
      </footer>
    </main>
  </div>
</template>

<style src="./Board.css" scoped></style>
