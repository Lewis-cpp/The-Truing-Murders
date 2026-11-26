import { onScopeDispose, ref, watch } from 'vue'
import type { ConversationMessageView, ConversationView } from '../api/types'

const PENDING_ROUNDS = ['PREPARING', 'GENERATING']
const CHAR_MS = 40

function instant(): boolean {
  // jsdom has no matchMedia, so unit tests and other non-browser hosts print at once.
  return (
    typeof window.matchMedia !== 'function' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** Types out only a reply that arrived while the page watched: from the round this page's
 *  last write created, or from a round it saw pending that has now settled. History,
 *  reloads and earlier replies print in full. */
export function useTypewriter(rounds: () => ConversationView[], freshRoundId: () => string | null) {
  const typingId = ref<string | null>(null)
  const shown = ref(0)
  const seenPending = new Set<string>()
  const played = new Set<string>()
  let chars: string[] = []
  let timer: ReturnType<typeof setInterval> | null = null

  function skip() {
    if (timer !== null) clearInterval(timer)
    timer = null
    typingId.value = null
  }

  function play(message: ConversationMessageView) {
    skip()
    played.add(message.message_id)
    if (instant()) return
    chars = Array.from(message.content)
    shown.value = 0
    typingId.value = message.message_id
    timer = setInterval(() => {
      if (++shown.value >= chars.length) skip()
    }, CHAR_MS)
  }

  watch(
    () =>
      rounds()
        .map(
          (round) => `${round.conversation_id}:${round.generation_status}:${round.messages.length}`,
        )
        .join('|'),
    () => {
      let target: ConversationMessageView | null = null
      for (const round of rounds()) {
        const replies = round.messages.filter((message) => message.speaker !== 'PLAYER')
        if (PENDING_ROUNDS.includes(round.generation_status)) {
          seenPending.add(round.conversation_id)
          // A retried round settles again; its new reply plays even under an old id.
          replies.forEach((message) => played.delete(message.message_id))
          continue
        }
        const live =
          round.conversation_id === freshRoundId() || seenPending.has(round.conversation_id)
        const reply = replies.at(-1)
        if (live && reply && !played.has(reply.message_id)) target = reply
      }
      if (target) play(target)
    },
    { immediate: true },
  )

  onScopeDispose(skip)

  /** The part of this message on screen now. */
  function text(message: ConversationMessageView): string {
    return message.message_id === typingId.value
      ? chars.slice(0, shown.value).join('')
      : message.content
  }

  return { typingId, text, skip }
}
