<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useNight, P, C, SAY, by } from './game'
import InterviewIcon from './InterviewIcon.vue'
import CaseText from './CaseText.vue'

const props = defineProps<{ mode: 'file' | 'challenge' }>()
const emit = defineEmits<{
  close: []
  present: [card: number]
  challenge: [claim: string, material: string]
}>()
const g = useNight()
const box = ref<HTMLDialogElement>()
const person = computed(() => g.s.p)
const target = computed(() => P[person.value])
const file = computed(() => props.mode === 'file')
const selected = ref<number>()
const claim = ref('')
const proof = ref('')
const notes = computed(() => g.s.log.map(by).filter((x) => x.p === person.value))
const materials = computed(() => g.s.log.map(by).filter((x) => x.note && x.id !== claim.value))
const excerpt = (id: string) => (id === 'initial' ? SAY[person.value - 4] : by(id).v || by(id).note)
function close() {
  if (!g.busy) emit('close')
}
function submit() {
  if (g.busy) return
  if (file.value && selected.value !== undefined) emit('present', selected.value)
  if (!file.value && claim.value && proof.value) emit('challenge', claim.value, proof.value)
}
onMounted(() => box.value?.showModal())
onBeforeUnmount(() => box.value?.close())
</script>
<template>
  <dialog
    data-picker-hover
    ref="box"
    :class="{ wide: !file }"
    aria-labelledby="action-title"
    @cancel.prevent="close"
    @click.self="close"
  >
    <section class="choices">
      <header>
        <div>
          <small>审讯室 · {{ target }}</small>
          <h2 id="action-title">{{ file ? '出示证物' : '指出矛盾' }}</h2>
        </div>
        <button class="close" aria-label="关闭" @click="close">
          <InterviewIcon name="close" />
        </button>
      </header>
      <template v-if="file">
        <div class="pile">
          <button
            v-for="id in g.ids"
            :key="id"
            :aria-pressed="id === selected"
            :data-testid="'present-card-' + id"
            @click="selected = id"
          >
            <InterviewIcon name="file" />{{ C[id] }}
          </button>
        </div>
        <div class="preview">
          <template v-if="selected !== undefined">
            <h3>{{ C[selected] }}</h3>
            <p v-for="(line, i) in g.cards[selected]" :key="i"><CaseText :text="line" /></p>
          </template>
          <p v-else>选择一份卷宗，查看内容后再出示。</p>
        </div>
      </template>
      <div v-else class="compare">
        <div>
          <h3>一 · {{ target }}的说法</h3>
          <div class="entries">
            <button
              :aria-pressed="claim === 'initial'"
              data-testid="claim-initial"
              @click="
                () => {
                  claim = 'initial'
                  proof = ''
                }
              "
            >
              <small>初询笔录</small><CaseText :text="excerpt('initial')" />
            </button>
            <button
              v-for="a in notes"
              :key="a.id"
              :aria-pressed="claim === a.id"
              :data-testid="'claim-' + a.id"
              @click="
                () => {
                  claim = a.id
                  proof = ''
                }
              "
            >
              <small>{{ a.name }}</small>
              <CaseText :text="excerpt(a.id)" />
            </button>
          </div>
        </div>
        <div>
          <h3>二 · 用哪条记录核对？</h3>
          <div class="entries">
            <p v-if="!materials.length">还没有补充记录，先去现场核对一下。</p>
            <button
              v-for="a in materials"
              :key="a.id"
              :aria-pressed="proof === a.id"
              :data-testid="'proof-' + a.id"
              @click="proof = a.id"
            >
              <small>{{ C[a.c] }} · {{ a.name }}</small>
              <CaseText :text="a.note" />
            </button>
          </div>
        </div>
      </div>
      <footer>
        <span v-if="!file"
          >{{ claim ? (claim === 'initial' ? '初询笔录' : by(claim).name) : '选择说法' }} ×
          {{ proof ? by(proof).name : '选择记录' }}</span
        >
        <button
          class="primary"
          data-testid="interview-confirm"
          :disabled="g.busy || (file ? selected === undefined : !claim || !proof)"
          @click="submit"
        >
          {{ file ? '出示给' + target : '当面质证' }}
        </button>
      </footer>
    </section>
  </dialog>
</template>
<style scoped>
dialog {
  width: min(650px, 94vw);
  border: 0;
  padding: 0;
  background: none;
  color: var(--tm-paper);
  max-height: none;
  overflow: visible;
  --line: 1px solid #d6be9238;
  --gold: #e6b263;
  --ink: #0e151d;
}
dialog.wide {
  width: min(1040px, 96vw);
}
dialog::backdrop {
  background: #01050b94;
  backdrop-filter: blur(5px);
}
.choices {
  display: flex;
  flex-direction: column;
  gap: 18px;
  max-height: 90dvh;
  padding: clamp(16px, 2vw, 30px);
  background: linear-gradient(145deg, #1b232d, #10161d);
  border: 1px solid #d9b67f88;
  box-shadow: 0 22px 75px #000b;
  border-radius: 8px;
  overflow: auto;
}
header,
footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
header {
  border-bottom: var(--line);
  padding-bottom: 12px;
}
h2,
h3,
small,
p {
  margin: 0;
}
h2,
h3 {
  font-family: var(--song);
  line-height: 1.6;
}
h3 {
  font-size: 1.15em;
}
small {
  display: block;
  color: var(--gold);
  font-size: 0.84em;
  line-height: 1.65;
}
button {
  font: inherit;
  text-align: left;
  color: inherit;
  cursor: pointer;
  background: #08101870;
  border: var(--line);
  border-radius: 4px;
  line-height: 1.6;
  padding: 10px 13px;
}
button:hover,
button[aria-pressed='true'] {
  background: #dfae5821;
  border-color: #e9b468;
}
button[aria-pressed='true'] {
  box-shadow: inset 3px 0 #e9b468;
}
.close {
  display: flex;
  align-items: center;
  padding: 8px;
}
.pile {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  min-height: 96px;
  overflow-y: auto;
}
.pile button {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pile svg {
  flex: none;
  color: #c9ad80;
}
.preview,
.entries,
.pile {
  scrollbar-width: thin;
  scrollbar-color: #b79764 #10171c;
}
.preview {
  background: var(--tm-parchment);
  color: #251c14;
  box-shadow: 0 4px 12px #0006;
  max-height: 26dvh;
  min-height: 74px;
  padding: 16px;
  overflow-y: auto;
  border-radius: 3px;
}
.preview p {
  line-height: 1.75;
}
.preview p + p {
  margin-top: 10px;
}
.compare {
  display: grid;
  grid-template-columns: 1fr 1.2fr;
  gap: 20px;
  min-height: 0;
}
.compare > div {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}
.entries {
  max-height: 54dvh;
  overflow: auto;
  padding: 2px 5px 2px 2px;
  overscroll-behavior: contain;
}
.entries button {
  display: block;
  width: 100%;
  margin-bottom: 8px;
}
.entries small {
  margin-bottom: 3px;
}
footer span {
  color: #cebe9e;
  font-size: 0.9em;
  line-height: 1.4;
}
.primary {
  color: #171514;
  background: linear-gradient(#f1c076, #ca903d);
  padding: 9px 20px;
  font-weight: 650;
  flex: none;
  margin-left: auto;
}
.primary:hover {
  background: #ffd28b;
}
.primary:disabled {
  filter: grayscale(0.6);
  opacity: 0.6;
  cursor: default;
}
@media (max-width: 640px) {
  .choices {
    gap: 12px;
    font-size: 14px;
  }
  .compare {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .compare > div {
    gap: 4px;
  }
  .entries {
    max-height: 26dvh;
  }
  .pile button {
    font-size: 13px;
    padding: 7px;
    gap: 4px;
  }
  .entries button {
    font-size: 13px;
    padding: 7px;
  }
  .preview {
    padding: 10px;
  }
  .entries small {
    font-size: 12px;
  }
}
</style>
