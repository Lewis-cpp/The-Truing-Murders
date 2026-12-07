// v2.0 week 2: portrait poses and the typewriter for new NPC replies.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import type { ConversationView } from '../src/api/types'
import { poseFor, portraitFor } from '../src/assets/stageManifest'
import { useTypewriter } from '../src/composables/useTypewriter'
import { conversation } from './fixtures'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('portrait poses', () => {
  it('folds the seven display states onto three poses', () => {
    expect(poseFor('CALM')).toBe('calm')
    for (const state of ['DEFENSIVE', 'NERVOUS', 'EVADING']) expect(poseFor(state)).toBe('tense')
    for (const state of ['PRESSURED', 'PARTIAL_CONFESSION', 'CONFESSION'])
      expect(poseFor(state)).toBe('shaken')
    expect(poseFor('SOMETHING_NEW')).toBe('calm')
  })

  it('returns calm, tense, and shaken portraits for case_001 NPCs, and null for unknown cases or NPCs', () => {
    for (const id of ['NPC01', 'NPC02', 'NPC03', 'NPC04']) {
      const slug = id.toLowerCase()
      expect(portraitFor('case_001', id, 'CALM')).toBe(`/art/${slug}_calm.webp`)
      for (const state of ['DEFENSIVE', 'NERVOUS', 'EVADING']) {
        expect(portraitFor('case_001', id, state)).toBe(`/art/${slug}_tense.webp`)
      }
      for (const state of ['PRESSURED', 'PARTIAL_CONFESSION', 'CONFESSION']) {
        expect(portraitFor('case_001', id, state)).toBe(`/art/${slug}_shaken.webp`)
      }
    }
    expect(portraitFor('case_001', 'NPC99', 'CALM')).toBeNull()
    expect(portraitFor('case_002', 'NPC01', 'CALM')).toBeNull()
    expect(portraitFor('case_002', 'NPC01')).toBeNull()
    expect(portraitFor(null, 'NPC01', 'CALM')).toBeNull()
  })
})

function motion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce, media: query }))
}

function pending(seq: number): ConversationView {
  const round = conversation(seq, '你在哪？', '')
  return { ...round, generation_status: 'GENERATING', messages: round.messages.slice(0, 1) }
}

function setup(initial: ConversationView[], fresh: string | null = null) {
  const rounds = ref(initial)
  const freshId = ref(fresh)
  const scope = effectScope()
  const typewriter = scope.run(() =>
    useTypewriter(
      () => rounds.value,
      () => freshId.value,
    ),
  )!
  return { rounds, freshId, scope, typewriter }
}

describe('typewriter', () => {
  it('prints history in full when the page loads', () => {
    motion(false)
    const old = conversation(1, '你好', '晚上好。')
    const { typewriter, scope } = setup([old])
    expect(typewriter.typingId.value).toBeNull()
    expect(typewriter.text(old.messages[1])).toBe('晚上好。')
    scope.stop()
  })

  it('types the reply of the round this page just created, then prints it whole', async () => {
    motion(false)
    vi.useFakeTimers()
    const { rounds, freshId, typewriter, scope } = setup([conversation(1, '你好', '晚上好。')])
    const reply = conversation(2, '昨晚呢？', '在资料室。')
    freshId.value = reply.conversation_id
    rounds.value = [...rounds.value, reply]
    await nextTick()

    const line = reply.messages[1]
    expect(typewriter.typingId.value).toBe(line.message_id)
    expect(typewriter.text(line)).toBe('')
    vi.advanceTimersByTime(80)
    expect(typewriter.text(line)).toBe('在资')
    vi.advanceTimersByTime(1000)
    expect(typewriter.typingId.value).toBeNull()
    expect(typewriter.text(line)).toBe('在资料室。')

    // Later reloads of the same list do not play it again.
    rounds.value = [...rounds.value]
    await nextTick()
    expect(typewriter.typingId.value).toBeNull()
    scope.stop()
  })

  it('types a round it saw pending once it settles, and skips on demand', async () => {
    motion(false)
    vi.useFakeTimers()
    const { rounds, typewriter, scope } = setup([pending(1)])
    const settled = conversation(1, '你在哪？', '我一直在值班室。')
    rounds.value = [settled]
    await nextTick()

    const line = settled.messages[1]
    expect(typewriter.typingId.value).toBe(line.message_id)
    typewriter.skip()
    expect(typewriter.text(line)).toBe('我一直在值班室。')
    scope.stop()
  })

  it('prints at once under reduced motion', async () => {
    motion(true)
    const { rounds, typewriter, scope } = setup([pending(1)])
    const settled = conversation(1, '你在哪？', '我一直在值班室。')
    rounds.value = [settled]
    await nextTick()
    expect(typewriter.typingId.value).toBeNull()
    expect(typewriter.text(settled.messages[1])).toBe('我一直在值班室。')
    scope.stop()
  })
})
