// Token-stack mouse arbiter, after Anchor's ui_mouse_capture: every overlay that needs a
// free cursor holds a token; the world may lock the pointer again only once none is held.

export interface PointerCapture {
  acquire(reason: string): number
  release(token: number): void
  readonly free: boolean
  reasons(): string[]
  onChange(listener: (free: boolean) => void): () => void
}

export function createPointerCapture(): PointerCapture {
  const holders = new Map<number, string>()
  const listeners = new Set<(free: boolean) => void>()
  let next = 1

  function emit() {
    for (const listener of listeners) listener(holders.size === 0)
  }

  return {
    acquire(reason) {
      const token = next++
      holders.set(token, reason)
      if (holders.size === 1) emit()
      return token
    },
    release(token) {
      // Releasing twice, or a token from before a restart, is harmless.
      if (holders.delete(token) && holders.size === 0) emit()
    },
    get free() {
      return holders.size === 0
    },
    reasons: () => [...holders.values()],
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export interface LookFilter {
  /** Drop the next event: browsers report a jump on the first move after (re)locking. */
  skipNext: boolean
}

export const MAX_LOOK_DELTA = 90

export function createLookFilter(): LookFilter {
  return { skipNext: true }
}

/** Clamps one mouse event against Pointer Lock spikes. Smoothing happens per frame in the
 *  controller, which eases the view toward the accumulated target so no motion is lost. */
export function filterLook(filter: LookFilter, dx: number, dy: number): [number, number] {
  if (filter.skipNext) {
    filter.skipNext = false
    return [0, 0]
  }
  const clamp = (v: number) => Math.max(-MAX_LOOK_DELTA, Math.min(MAX_LOOK_DELTA, v))
  return [clamp(dx), clamp(dy)]
}
