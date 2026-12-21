<script setup lang="ts">
import { useFieldSound } from './fieldAudio'
import ArchiveStamp from './ArchiveStamp.vue'
import { ref, onMounted } from 'vue'
import CaseText from './CaseText.vue'
import { art, useNight } from './game'
const sound = useFieldSound()
const g = useNight()
import { useInspection } from './useInspection'
const props = defineProps<{ kind: 'books' | 'report' }>()
const { ready, failed, mark: replay, circle, hint, complete } = useInspection(props.kind)
defineEmits(['close'])
const panel = ref<HTMLDialogElement>()
onMounted(() => {
  panel.value?.showModal()
  sound('paper')
})
</script>
<template>
  <dialog
    ref="panel"
    aria-label="查看纸质证物"
    @close="$emit('close')"
    @keydown.q.prevent="panel?.close()"
    @click.self="panel?.close()"
  >
    <div class="station">
      <article
        class="photo"
        :key="replay"
        :style="{
          backgroundImage: 'url(' + art(kind === 'books' ? 'night/ledger' : 'night/report') + ')',
        }"
      >
        <section v-if="kind === 'books'">
          <small>澄明研究所 / 实验组</small>
          <h2>实验耗材记录</h2>
          <p>批次标识 {{ g.batch }}</p>
          <div
            v-for="(row, i) in [
              ['本期入库', '100 盒'],
              ['各组实耗合计', '60 盒'],
            ]"
            :key="i"
          >
            {{ row[0]
            }}<strong
              >{{ row[1]
              }}<svg aria-hidden="true" viewBox="0 0 140 60">
                <path
                  pathLength="1"
                  :style="{ animationDelay: 0.3 + i * 0.6 + 's' }"
                  d="M112 9 C77 -2 3 9 5 35 S131 60 135 28 Q136 4 81 7"
                /></svg
            ></strong>
          </div>
          <p>各组已签字确认</p>
          <aside>领回未用，不计入本次消耗。<br />汇总人 林澄</aside>
        </section>
        <section v-else>
          <small>澄明研究所 / 所长办公室</small>
          <h2>现场检验报告</h2>
          <div>死者 <b>陆衡</b></div>
          <div>发现时间 <b>21:22</b></div>
          <div>报警时间 <b>21:25</b></div>
          <p>许岚发现陆衡倒在办公桌旁，呼叫同事。内线听筒悬在桌沿。</p>
          <p>初步检验确认他杀，遇袭时刻待查。</p>
          <label>初检</label>
        </section>
      </article>

      <div class="notes">
        <header>
          {{ kind === 'books' ? '资料室' : '所长办公室' }} / 现场勘查
          <button aria-label="关闭" @click="panel?.close()">×</button>
        </header>
        <div v-if="!ready" class="inspect-guide" aria-live="polite">
          <small>现场观察</small>
          <h2>实验记录</h2>
          <strong>{{ hint }}</strong>
          <button v-if="failed" @click="complete">保存失败，点击重试</button>
        </div>
        <div v-else class="sheet">
          <ArchiveStamp :exhibit="kind" />
          <template v-if="kind === 'books'">
            <small>澄明研究所 / 用量核查</small>
            <h2>实验记录</h2>
            <p>
              <CaseText :text="g.batch + ' 本期入库 100 盒。各组签字确认的实际用量合计 60 盒。'" />
            </p>
            <details open>
              <summary>勘查笔录 · 记录本末页</summary>
              <p>好几页都写着同一句话。</p>
              <p>“领回未用，不计入本次消耗。”</p>
              <p><CaseText text="最后一页，林澄在合计旁边又算了一遍。" /></p>
            </details>
          </template>
          <template v-else>
            <small>澄明研究所 / 初检记录</small>
            <h2>现场检验报告</h2>
            <p><CaseText text="初步检验确认陆衡死于他杀，遇袭时刻待查。" /></p>
            <details open>
              <summary>现场笔录 · 发现经过</summary>
              <p><CaseText text="21:22 许岚发现陆衡倒在办公桌旁，随即呼叫同事。" /></p>
              <p><CaseText text="21:25 正式报警。" /></p>
              <p>桌上的内线电话没有挂好，听筒悬在桌沿。</p>
            </details>
          </template>
        </div>
        <button v-if="ready" class="ng-btn gold" @click="g.boardCard(kind === 'books' ? 5 : 0)">
          已录入卷宗，点击查看
        </button>
        <footer>
          <button @click="panel?.close()">收起 Q</button
          ><button v-if="kind === 'books'" @click="circle">重新圈注</button>
        </footer>
      </div>
    </div>
  </dialog>
</template>
<style scoped src="./inspection.css"></style>
<style scoped>
.notes small {
  letter-spacing: 0.11em;
}
.notes h2 {
  margin: 0.45em 0;
  letter-spacing: 0.06em;
}
.notes p {
  line-height: 1.85;
  margin: 0.55em 0;
}
article {
  container-type: inline-size;
}
section {
  margin: 22% 18% 0 14%;
  font: 500 3.65cqw/1.65 var(--song);
  color: #30231c;
  mix-blend-mode: multiply;
}
article small {
  letter-spacing: 0.14em;
}
article h2 {
  font: bold 6cqw/1.9 var(--song);
  text-align: center;
  letter-spacing: 0.12em;
  border-bottom: 0.6cqw double;
  margin: 1cqw 0 3cqw;
}
article div {
  display: flex;
  justify-content: space-between;
  border-bottom: 1px solid #47332488;
  padding: 1.6cqw 3cqw;
}
article p {
  margin: 3cqw 0;
}
strong,
article aside {
  font:
    4.4cqw/1.7 KaiTi,
    serif;
  color: #173450;
  position: relative;
}
article aside {
  font-size: 3.9cqw;
  transform: rotate(-2deg);
  margin-top: 8cqw;
}
svg {
  position: absolute;
  width: 26cqw;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%) rotate(-4deg);
  fill: none;
  stroke: #bf251c;
  stroke-width: 3;
  stroke-linecap: round;
}
path {
  stroke-dasharray: 1;
  animation: circle 0.48s ease-out backwards;
}
@keyframes circle {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  path {
    animation: none;
  }
}
article label {
  float: right;
  transform: rotate(-9deg);
  color: #a13227;
  border: 0.7cqw double;
  padding: 0 2cqw;
  font-weight: bold;
  letter-spacing: 0.2em;
}
</style>
