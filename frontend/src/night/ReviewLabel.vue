<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useNight } from './game'

const props = defineProps<{ id?: string }>()
const g = useNight()
const label = ref<HTMLElement>()
let observer: IntersectionObserver | undefined

// A clipped summary or an offscreen paragraph does not count as viewed.
watch(
  [label, () => props.id],
  ([el, id]) => {
    observer?.disconnect()
    if (!el || !id || !g.s.unreadReviews.includes(id)) return
    if (typeof IntersectionObserver === 'undefined') {
      g.markReviewRead(id)
      return
    }
    observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && el.isConnected && props.id === id) {
        g.markReviewRead(id)
        observer?.disconnect()
      }
    })
    observer.observe(el)
  },
  { flush: 'post' },
)
onBeforeUnmount(() => observer?.disconnect())
</script>
<template>
  <strong v-if="id" ref="label">补充核查</strong>
</template>
<style scoped>
strong {
  display: block;
  margin-bottom: 0.35em;
  font-size: 0.88em;
  letter-spacing: 0.12em;
  border-left: 3px solid #bd873c;
  padding-left: 0.55em;
}
</style>
