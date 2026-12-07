import { createApp, defineComponent, h, ref, computed } from 'vue'
import { backdropSpecFor } from './assets/stageManifest'
import { useAtmosphereCanvas } from './composables/useAtmosphereCanvas'
import { WORLD_CASE_ID } from './world3d/floorplan'

const keys = ['cover', 'S01', 'S02', 'S03', 'S04', 'interrogation']

createApp(
  defineComponent(() => {
    const key = ref(new URLSearchParams(location.search).get('stage') ?? 'cover')
    const spec = computed(() => backdropSpecFor(WORLD_CASE_ID, key.value))
    const canvas = ref<HTMLCanvasElement | null>(null)
    useAtmosphereCanvas(canvas, () => spec.value.atmosphere)
    return () => [
      h('img', { src: spec.value.image, style: { objectPosition: spec.value.position } }),
      h('canvas', { ref: canvas }),
      h('div', { class: 'vignette' }),
      h(
        'nav',
        keys.map((k) => h('button', { onClick: () => (key.value = k) }, k)),
      ),
    ]
  }),
).mount('#app')
