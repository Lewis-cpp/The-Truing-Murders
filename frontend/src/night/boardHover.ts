import { useAudio } from '../composables/useAudio'

// Wait for actual movement so returning to the board under a stationary mouse stays quiet.
export function useBoardHover(selector?: string) {
  const audio = useAudio()
  let hovered: EventTarget | null = null
  return {
    pointermove(event: PointerEvent) {
      if (event.pointerType !== 'mouse') return
      const target =
        selector && event.target instanceof Element
          ? event.target.closest(selector)
          : event.currentTarget
      if (hovered === target) return
      hovered = target
      if (target instanceof Element) {
        audio.playSfx(target.closest('[data-picker-hover]') ? 'pickerHover' : 'hover')
      }
    },
    pointerleave() {
      hovered = null
    },
  }
}
