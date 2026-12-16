import { computed, ref, onBeforeUnmount, onMounted } from 'vue'
import { useFieldSound } from './fieldAudio'
import { useNight } from './game'

// Only a displayed detail sheet counts as reviewed, even for preloaded evidence.
export function useInspection(id: string) {
  const sound = useFieldSound()
  const g = useNight()
  const ink = ['books', 'sum', 'diff'].includes(id)
  const interactive = ink || ['video', 'after', 'frame', 'call', 'packet', 'chat'].includes(id)
  const ready = ref(!interactive || g.s.stamped.includes(id))
  const failed = ref(false)
  const mark = ref(0)
  let timer: number | undefined
  async function complete() {
    if (ready.value || g.busy) return
    failed.value = false
    if (id === 'frame') {
      if (!g.s.opened.includes(1)) g.s.opened.push(1)
      g.s.idx = 1
    } else if (!g.has(id) && !(await g.act(id))) {
      failed.value = true
      return
    }
    ready.value = true
  }
  function reset() {
    ready.value = false
  }
  function circle() {
    reset()
    sound('ink')
    mark.value++
    window.clearTimeout(timer)
    timer = window.setTimeout(complete, 1450)
  }
  onMounted(() => {
    if (ink && !ready.value) circle()
  })
  onBeforeUnmount(() => window.clearTimeout(timer))
  const hint = computed(() =>
    id === 'books'
      ? '留意红笔圈出的入库量和实耗量。'
      : id === 'diff'
        ? '对照两份记录中圈出的用量。'
        : '留意登记表上圈出的两处数字。',
  )
  return { ready, failed, mark, complete, reset, circle, hint }
}
