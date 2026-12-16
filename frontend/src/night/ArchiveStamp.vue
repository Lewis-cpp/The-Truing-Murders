<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { useNight } from './game'
import { useFieldSound } from './fieldAudio'
const { exhibit } = defineProps<{ exhibit: string }>()
const g = useNight()
const fresh = !g.s.stamped.includes(exhibit)
const sound = useFieldSound()
let timer: number | undefined
onMounted(() => {
  if (!fresh) return
  g.s.stamped.push(exhibit)
  timer = window.setTimeout(() => sound('stamp'), 350)
})
onBeforeUnmount(() => window.clearTimeout(timer))
</script>
<template>
  <span class="seal" :class="{ fresh }" role="status">已归档</span>
</template>
<style scoped>
.seal {
  float: right;
  color: #973d28;
  font: bold clamp(15px, 1.22vw, 21px)/1.4 var(--song);
  letter-spacing: 0.14em;
  padding: 0.15em 0.3em 0.15em 0.44em;
  margin: 0.28em 0.18em 0.45em 0.5em;
  border: 3px double;
  border-radius: 3px;
  transform: rotate(-9deg);
  opacity: 0.88;
}
.seal.fresh {
  animation: imprint 0.33s 0.24s both;
}
@keyframes imprint {
  0% {
    opacity: 0;
    transform: scale(1.6) rotate(-14deg);
  }
  36% {
    opacity: 1;
    transform: scale(0.92) rotate(-9deg);
  }
  65% {
    transform: scale(1.03) rotate(-9deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .seal.fresh {
    animation: none;
  }
}
</style>
