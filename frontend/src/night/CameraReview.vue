<script setup lang="ts">
import { ref } from 'vue'
import { useFieldSound } from './fieldAudio'
import { art } from './game'
const { after } = defineProps<{ after: boolean }>()
const sound = useFieldSound()
const emit = defineEmits(['complete'])
const clips = after
  ? [
      ['21:08', '停电期间，监控信号中断。'],
      ['21:18', '恢复供电时，沈砚已在等候区。'],
      ['21:22', '许岚推开所长办公室的门。'],
      ['几秒后', '许岚冲出办公室呼救。'],
    ]
  : [
      ['起始', '林澄沿走廊向资料室走来。'],
      ['片刻后', '她停在门口，回头张望。'],
      ['随后', '她走进资料室。'],
      ['十几分钟后', '她抱着笔记本离开。'],
    ]
const current = ref(-1)
const viewed = ref(new Set<number>())
const readingLoaded = ref(!after)
const loaded = ref(false)
const error = ref(false)
const retry = ref(0)
function select(i: number) {
  if (!loaded.value || (i === 1 && !readingLoaded.value)) return
  sound('key')
  current.value = i
  if (viewed.value.has(i)) return
  viewed.value.add(i)
  if (viewed.value.size === clips.length) emit('complete')
}
function reload() {
  error.value = false
  retry.value++
}
</script>
<template>
  <section class="camera">
    <div class="meta">
      <span>CAM 01 / 中央走廊</span><b>{{ after ? '案发当晚' : '案发前三天' }}</b>
    </div>
    <div class="screen">
      <img v-if="current < 0" class="idle" :src="art('night/cctv')" alt="中央走廊" />
      <img
        v-if="after"
        v-show="current === 1"
        :key="'reading' + retry"
        class="reading"
        :src="art('night/camera-2118')"
        alt="沈砚坐在长椅上，翘着腿低头看书"
        @load="readingLoaded = true"
        @error="error = true"
      />
      <img
        v-show="current >= 0 && !(after && current === 1)"
        :key="retry"
        class="strip"
        :src="art(after ? 'night/camera-night' : 'night/camera-before')"
        :alt="clips[current]?.[1] || ''"
        :style="{ left: current % 2 ? '-101%' : '-1%', top: current >= 2 ? '-101%' : '-1%' }"
        @load="loaded = true"
        @error="error = true"
      />
      <button v-if="error" @click="reload">画面加载失败，点击重试</button>
      <span v-else-if="current < 0">{{ loaded ? '选择回放时段' : '正在调取录像…' }}</span>
      <span v-else-if="after && current === 0">信号中断</span>
      <small v-if="current >= 0">▸ {{ clips[current][0] }}</small>
    </div>
    <div class="progress">
      <span>录像回放</span
      ><span aria-live="polite">已查看 {{ viewed.size }} / {{ clips.length }}</span>
    </div>
    <div class="track" role="group" aria-label="监控时段">
      <button
        v-for="([label], i) in clips"
        :key="label"
        :disabled="!loaded || (i === 1 && !readingLoaded)"
        :aria-pressed="current === i"
        :aria-label="label + (viewed.has(i) ? ' 已查看' : ' 未查看')"
        :class="{ seen: viewed.has(i) }"
        @click="select(i)"
      >
        <i>{{ viewed.has(i) ? '✓' : '' }}</i
        >{{ label }}
      </button>
    </div>
    <p aria-live="polite">{{ current < 0 ? '可按任意顺序查看四个时段' : clips[current][1] }}</p>
  </section>
</template>
<style scoped>
.camera {
  position: absolute;
  inset: 0;
  padding: 6% 4%;
  background: linear-gradient(145deg, #252e35, #0b1016 80%);
  font: 3.45cqw/1.5 system-ui;
  color: #e7e5dd;
  font-variant-numeric: tabular-nums;
}
.meta,
.progress {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.meta span:before {
  content: '';
  display: inline-block;
  width: 1.6cqw;
  height: 1.6cqw;
  border-radius: 50%;
  background: #df7255;
  margin-right: 2cqw;
  vertical-align: middle;
}
.meta b,
.progress span:last-child {
  color: #e6bf80;
  font-weight: 500;
}
.screen {
  position: relative;
  overflow: hidden;
  aspect-ratio: 16/9;
  background: black;
  margin: 6% 0 7%;
  box-shadow:
    0 0 0 1px #ffffff23,
    0 6px 18px #0007;
  display: grid;
  place-items: center;
}
.screen img {
  position: absolute;
  pointer-events: none;
}
.reading {
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.idle {
  width: 100%;
  filter: brightness(0.45);
}
.strip {
  width: 202%;
  height: 202%;
  max-width: none;
  max-height: none;
}
.screen:after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: repeating-linear-gradient(#0002 0 1px, transparent 1px 4px);
}
.screen span,
.screen button,
.screen small {
  position: relative;
  z-index: 1;
  padding: 1% 3%;
  background: #000a;
  color: white;
}
.screen small {
  position: absolute;
  left: 2%;
  bottom: 3%;
}
.track {
  position: relative;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  margin-top: 3%;
}
.track:before {
  content: '';
  position: absolute;
  top: 4cqw;
  left: 12.5%;
  right: 12.5%;
  height: 2px;
  background: #65563f;
}
.track button {
  position: relative;
  color: #d2cfc6;
  font-size: 3.35cqw;
  padding: 1cqw 0 2cqw;
}
.track i {
  display: grid;
  place-items: center;
  width: 6cqw;
  height: 6cqw;
  background: #18222a;
  border: 1px solid #c29b62;
  margin: 0 auto 2cqw;
  border-radius: 50%;
  font-style: normal;
}
.track .seen i {
  background: #dca859;
  color: #201707;
}
.track button:hover i,
.track button[aria-pressed='true'] i {
  outline: 1px solid #f3c783;
  outline-offset: 3px;
}
.track button[aria-pressed='true'] {
  color: #ffd692;
}
p {
  text-align: center;
  border-top: 1px solid #ffffff22;
  margin: 3% 0 0;
  padding-top: 4%;
  color: #d1c5b1;
}
</style>
