// Pure clue classification helpers for the Crimaster bottom character filter strip.
// Uses strictly player-visible DTO fields — never hardcodes case data or spoilers.
import type {
  EvidenceView,
  KnownInformation,
  NpcView,
  RelationshipNode,
  TimelineItem,
} from '../api/types'

export const ALL_CLUES_FILTER = 'ALL'

export type CharacterFilterKind = 'all' | 'victim' | 'suspect' | 'other'

export interface CharacterFilterItem {
  id: string
  name: string
  roleLabel: string
  publicIdentity: string
  kind: CharacterFilterKind
  count: number
  displayState: string | null
  isActiveNpc: boolean
}

export interface ClueClassification {
  filters: CharacterFilterItem[]
  byCharacter: Record<string, string[]>
  charactersByEvidence: Record<string, string[]>
}

export interface CharacterMatchTarget {
  id: string
  name: string
  presentedEvidenceIds?: readonly string[]
}

const VICTIM_ROLE_RE = /(?:victim|死者|被害人|受害者)/i
const ASCII_WORD_RE = /^[a-z0-9 _-]+$/i
const LINK_ID_KEYS = [
  'character_id',
  'npc_id',
  'target_id',
  'from_character_id',
  'to_character_id',
  'subject_id',
  'ref_id',
  'id',
] as const
const LINK_LIST_KEYS = ['participant_ids', 'character_ids', 'npc_ids'] as const
const LINK_LABEL_KEYS = ['name', 'label', 'character', 'title'] as const

function isVictimNode(node: RelationshipNode): boolean {
  return (
    node.character_id.toUpperCase().includes('VICTIM') ||
    VICTIM_ROLE_RE.test(node.role) ||
    VICTIM_ROLE_RE.test(node.public_identity)
  )
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function textMentionsName(text: string | null | undefined, name: string): boolean {
  const needle = name.trim()
  if (!text || !needle) return false
  if (ASCII_WORD_RE.test(needle)) {
    return new RegExp(`\\b${escapeRegExp(needle)}\\b`, 'i').test(text)
  }
  return text.includes(needle)
}

/** Pulls public character IDs and human-readable labels from heterogeneous evidence `links`. */
export function extractLinkCharacterRefs(links: readonly unknown[]): {
  ids: Set<string>
  labels: string[]
} {
  const ids = new Set<string>()
  const labels: string[] = []
  for (const entry of links) {
    if (typeof entry === 'string') {
      const trimmed = entry.trim()
      if (trimmed) {
        ids.add(trimmed)
        labels.push(trimmed)
      }
      continue
    }
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    for (const key of LINK_ID_KEYS) {
      const value = record[key]
      if (typeof value === 'string' && value.trim()) ids.add(value.trim())
    }
    for (const key of LINK_LIST_KEYS) {
      const list = record[key]
      if (!Array.isArray(list)) continue
      for (const item of list) {
        if (typeof item === 'string' && item.trim()) ids.add(item.trim())
      }
    }
    for (const key of LINK_LABEL_KEYS) {
      const value = record[key]
      if (typeof value === 'string' && value.trim()) labels.push(value.trim())
    }
  }
  return { ids, labels }
}

/** Checks whether a discovered evidence item relates to a character using public fields only. */
export function evidenceMatchesCharacter(
  item: EvidenceView,
  target: CharacterMatchTarget,
): boolean {
  if (target.presentedEvidenceIds?.includes(item.evidence_id)) return true
  if (item.source.id && item.source.id === target.id) return true
  if (textMentionsName(item.source.label, target.name)) return true
  if (textMentionsName(item.name, target.name)) return true
  if (textMentionsName(item.content, target.name)) return true

  if (item.links.length > 0) {
    const refs = extractLinkCharacterRefs(item.links)
    if (refs.ids.has(target.id)) return true
    if (refs.labels.some((label) => textMentionsName(label, target.name))) return true
  }
  return false
}

interface CandidateCharacter {
  id: string
  name: string
  roleLabel: string
  publicIdentity: string
  kind: Exclude<CharacterFilterKind, 'all'>
  displayState: string | null
  isActiveNpc: boolean
  presentedEvidenceIds: readonly string[]
}

function collectCharacters(
  nodes: readonly RelationshipNode[],
  npcs: readonly NpcView[],
): CandidateCharacter[] {
  const npcMap = new Map(npcs.map((item) => [item.npc_id, item]))
  const seen = new Set<string>()
  const victims: CandidateCharacter[] = []
  const suspects: CandidateCharacter[] = []
  const others: CandidateCharacter[] = []

  for (const node of nodes) {
    if (seen.has(node.character_id)) continue
    seen.add(node.character_id)
    const linkedNpc = npcMap.get(node.character_id)
    if (isVictimNode(node)) {
      victims.push({
        id: node.character_id,
        name: node.name,
        roleLabel: '死者',
        publicIdentity: node.public_identity || node.role,
        kind: 'victim',
        displayState: linkedNpc?.display_state ?? null,
        isActiveNpc: linkedNpc?.is_active ?? false,
        presentedEvidenceIds: linkedNpc?.presented_evidence_ids ?? [],
      })
    } else if (linkedNpc) {
      suspects.push({
        id: node.character_id,
        name: node.name,
        roleLabel: '嫌疑人',
        publicIdentity: linkedNpc.public_identity || node.public_identity || node.role,
        kind: 'suspect',
        displayState: linkedNpc.display_state,
        isActiveNpc: linkedNpc.is_active,
        presentedEvidenceIds: linkedNpc.presented_evidence_ids,
      })
    } else {
      others.push({
        id: node.character_id,
        name: node.name,
        roleLabel: node.role || '相关人物',
        publicIdentity: node.public_identity || node.role,
        kind: 'other',
        displayState: null,
        isActiveNpc: false,
        presentedEvidenceIds: [],
      })
    }
  }

  for (const person of npcs) {
    if (seen.has(person.npc_id)) continue
    seen.add(person.npc_id)
    suspects.push({
      id: person.npc_id,
      name: person.name,
      roleLabel: '嫌疑人',
      publicIdentity: person.public_identity,
      kind: 'suspect',
      displayState: person.display_state,
      isActiveNpc: person.is_active,
      presentedEvidenceIds: person.presented_evidence_ids,
    })
  }

  return [...victims, ...suspects, ...others]
}

/** Builds `全部` + victim + suspects filter entries with per-character clue counts. */
export function classifyClues(
  evidence: readonly EvidenceView[],
  nodes: readonly RelationshipNode[] = [],
  npcs: readonly NpcView[] = [],
): ClueClassification {
  const candidates = collectCharacters(nodes, npcs)
  const byCharacter: Record<string, string[]> = {}
  const charactersByEvidence: Record<string, string[]> = {}

  for (const item of evidence) {
    charactersByEvidence[item.evidence_id] = []
  }

  for (const person of candidates) {
    const matchedIds: string[] = []
    for (const item of evidence) {
      if (evidenceMatchesCharacter(item, person)) {
        matchedIds.push(item.evidence_id)
        charactersByEvidence[item.evidence_id].push(person.id)
      }
    }
    byCharacter[person.id] = matchedIds
  }

  const filters: CharacterFilterItem[] = [
    {
      id: ALL_CLUES_FILTER,
      name: '全部',
      roleLabel: '',
      publicIdentity: '全部已获证物',
      kind: 'all',
      count: evidence.length,
      displayState: null,
      isActiveNpc: false,
    },
    ...candidates.map((person) => ({
      id: person.id,
      name: person.name,
      roleLabel: person.roleLabel,
      publicIdentity: person.publicIdentity,
      kind: person.kind,
      count: byCharacter[person.id]?.length ?? 0,
      displayState: person.displayState,
      isActiveNpc: person.isActiveNpc,
    })),
  ]

  return { filters, byCharacter, charactersByEvidence }
}

/** Filters evidence by `ALL` or a specific character ID using a precomputed or fresh classification. */
export function filterCluesByCharacter(
  evidence: readonly EvidenceView[],
  filterId: string,
  classification?: ClueClassification,
  nodes: readonly RelationshipNode[] = [],
  npcs: readonly NpcView[] = [],
): EvidenceView[] {
  if (!filterId || filterId === ALL_CLUES_FILTER) return [...evidence]
  const map = classification ?? classifyClues(evidence, nodes, npcs)
  const matched = new Set(map.byCharacter[filterId] ?? [])
  return evidence.filter((item) => matched.has(item.evidence_id))
}

/** Resolves human-readable labels for an evidence item's `known_conflicts` using public DTOs only. */
export function evidenceConflictLabels(
  item: EvidenceView,
  knownInformation: readonly KnownInformation[] = [],
  timelineItems: readonly TimelineItem[] = [],
  allEvidence: readonly EvidenceView[] = [],
): string[] {
  if (!item.known_conflicts.length) return []
  const infoMap = new Map(knownInformation.map((info) => [info.information_ref.id, info]))
  const timelineMap = new Map(timelineItems.map((event) => [event.timeline_event_id, event]))
  const evidenceMap = new Map(allEvidence.map((ev) => [ev.evidence_id, ev]))

  return item.known_conflicts.map((ref) => {
    if (ref.kind === 'KNOWLEDGE') {
      const info = infoMap.get(ref.id)
      if (info) {
        const speaker = info.source.label ? `${info.source.label}口供` : '证词'
        return `与${speaker}「${info.content}」存在矛盾`
      }
    }
    if (ref.kind === 'TIMELINE_EVENT') {
      const event = timelineMap.get(ref.id)
      if (event) {
        return `与时间线「${event.title}（${event.time_label}）」存在矛盾`
      }
    }
    if (ref.kind === 'EVIDENCE') {
      const other = evidenceMap.get(ref.id)
      if (other) {
        return `与证物「${other.evidence_id} · ${other.name}」存在矛盾`
      }
    }
    return `与记录 ${ref.id} 存在已知矛盾`
  })
}
