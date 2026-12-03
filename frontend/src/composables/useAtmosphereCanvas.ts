import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue'
import type { BackdropAtmosphere } from '../assets/stageManifest'
import type { AtmosphereScene } from './atmosphereScene'

/** Drives the live WebGL atmosphere (rain, bokeh dust, light cones, ripples) behind the
 *  stage UI, pausing automatically when hidden or under reduced motion. Three.js loads
 *  lazily so it never blocks the first paint; without WebGL the CSS layers carry the mood. */
export function useAtmosphereCanvas(
  canvasRef: Ref<HTMLCanvasElement | null>,
  getAtmosphere: () => BackdropAtmosphere | undefined,
) {
  let fx: AtmosphereScene | null = null
  let rafId: number | null = null
  let reduced = false
  let unmounted = false
  let finePointer = false
  let mq: MediaQueryList | null = null

  function tick(now: number) {
    if (!fx || reduced || document.visibilityState === 'hidden') {
      rafId = null
      return
    }
    fx.render(now / 1000)
    rafId = window.requestAnimationFrame(tick)
  }

  function startLoop() {
    if (reduced || !fx || rafId !== null || document.visibilityState === 'hidden') return
    rafId = window.requestAnimationFrame(tick)
  }

  function stopLoop() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
  }

  function resize() {
    fx?.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio)
  }

  function onPointerMove(event: PointerEvent) {
    if (!finePointer || !window.innerWidth || !window.innerHeight) return
    fx?.setPointer(
      event.clientX / window.innerWidth - 0.5,
      event.clientY / window.innerHeight - 0.5,
    )
  }

  function onMotionChange(event: MediaQueryListEvent) {
    reduced = event.matches
    if (reduced) {
      stopLoop()
      fx?.clear()
    } else {
      startLoop()
    }
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') stopLoop()
    else startLoop()
  }

  const stopWatch = watch(getAtmosphere, (atmosphere) => {
    fx?.setAtmosphere(atmosphere)
    startLoop()
  })

  onMounted(async () => {
    if (typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)) return
    const canvas = canvasRef.value
    if (!canvas) return

    mq = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null
    reduced = mq?.matches ?? false
    finePointer = window.matchMedia?.('(pointer: fine)').matches ?? false
    mq?.addEventListener('change', onMotionChange)
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('visibilitychange', onVisibilityChange)

    try {
      const { createAtmosphereScene } = await import('./atmosphereScene')
      if (unmounted) return
      fx = createAtmosphereScene(canvas)
    } catch {
      return // no WebGL, or the chunk failed to load: the CSS layers still show
    }
    resize()
    fx.setAtmosphere(getAtmosphere())
    startLoop()
  })

  onBeforeUnmount(() => {
    unmounted = true
    stopWatch()
    stopLoop()
    fx?.dispose()
    fx = null
    if (typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)) return
    mq?.removeEventListener('change', onMotionChange)
    window.removeEventListener('resize', resize)
    window.removeEventListener('pointermove', onPointerMove)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  })
}
