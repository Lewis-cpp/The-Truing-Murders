import type { CaseSummary } from '../api/types'

const ART_BASE = `${import.meta.env.BASE_URL}art/`
export const detectiveMark = `${ART_BASE}detective-mark.webp`

export type BackdropAtmosphere =
  'rain' | 'warm-lamp' | 'copier' | 'datacenter' | 'alarm' | 'spotlight'

export interface BackdropSpec {
  fallback: string
  image?: string
  position?: string
  atmosphere?: BackdropAtmosphere
  leftScrim?: boolean
}

// Platform-level lobby and prologue cover: rainy institute at night, one amber light high up.
const coverBackdrop: BackdropSpec = {
  fallback:
    'radial-gradient(ellipse 40% 30% at 70% 12%, color-mix(in srgb, var(--tm-amber) 28%, transparent), transparent 70%), linear-gradient(180deg, #1a2230 0%, var(--tm-ink) 75%)',
  image: `${ART_BASE}cover_rainy_institute.webp`,
  position: '50% 35%',
  atmosphere: 'rain',
}

// Neutral image-less backdrop for cases that do not ship custom stage art yet.
const neutralBackdrop: BackdropSpec = {
  fallback:
    'radial-gradient(ellipse 50% 45% at 72% 38%, color-mix(in srgb, var(--tm-paper) 10%, transparent), transparent 72%), linear-gradient(180deg, #161c26 0%, var(--tm-ink) 88%)',
}

// Backdrops per case and stage. Every stage keeps its CSS gradient as an instant fallback
// behind or in place of raster art.
const backdropSpecs: Record<string, Record<string, BackdropSpec>> = {
  case_001: {
    // Room light sits on the right: the survey card covers the left of the stage.
    // S01 archive room: warm brown walls, a desk lamp.
    S01: {
      fallback:
        'radial-gradient(ellipse 45% 55% at 80% 40%, color-mix(in srgb, var(--tm-amber) 45%, transparent), transparent 70%), linear-gradient(160deg, #2b2118 0%, #120f0c 85%)',
      image: `${ART_BASE}scene_s01_archive.webp`,
      position: '66% 52%',
      atmosphere: 'warm-lamp',
      leftScrim: true,
    },
    // S02 reference room: grey-green, the copier's standby light.
    S02: {
      fallback:
        'radial-gradient(ellipse 40% 45% at 82% 65%, rgb(110 190 140 / 38%), transparent 70%), linear-gradient(170deg, #1e2622 0%, #0d110f 85%)',
      image: `${ART_BASE}scene_s02_reference.webp`,
      position: '70% 55%',
      atmosphere: 'copier',
      leftScrim: true,
    },
    // S03 data room: cold blue, rows of rack lights.
    S03: {
      fallback:
        'repeating-linear-gradient(90deg, rgb(90 150 230 / 14%) 0 3px, transparent 3px 56px), radial-gradient(ellipse 45% 60% at 80% 50%, rgb(70 130 220 / 35%), transparent 70%), linear-gradient(180deg, #13203a 0%, #0a0f1a 85%)',
      image: `${ART_BASE}scene_s03_datacenter.webp`,
      position: '74% 56%',
      atmosphere: 'datacenter',
      leftScrim: true,
    },
    // S04 power room: dark red, alarm glow over the panel and an amber work light.
    S04: {
      fallback:
        'radial-gradient(ellipse 40% 45% at 78% 30%, color-mix(in srgb, var(--tm-crimson) 45%, transparent), transparent 70%), radial-gradient(ellipse 35% 35% at 88% 80%, color-mix(in srgb, var(--tm-amber) 30%, transparent), transparent 70%), linear-gradient(180deg, #2a1716 0%, #110b0b 85%)',
      image: `${ART_BASE}scene_s04_power.webp`,
      position: '68% 52%',
      atmosphere: 'alarm',
      leftScrim: true,
    },
    // Interrogation and accusation: a single top light over the table.
    interrogation: {
      fallback:
        'radial-gradient(ellipse 30% 55% at 50% 0%, color-mix(in srgb, var(--tm-paper) 22%, transparent), transparent 75%), linear-gradient(180deg, #141a24 0%, #0b0e13 90%)',
      image: `${ART_BASE}scene_interrogation.webp`,
      position: '50% 35%',
      atmosphere: 'spotlight',
    },
  },
}

export function backdropSpecFor(caseId: string | null | undefined, key: string): BackdropSpec {
  if (key === 'cover') return coverBackdrop
  if (!caseId) return neutralBackdrop
  const caseTable = backdropSpecs[caseId]
  if (!caseTable) return neutralBackdrop
  return caseTable[key] ?? coverBackdrop
}

export function backdropFor(caseId: string | null | undefined, key: string): string {
  return backdropSpecFor(caseId, key).fallback
}

// Portraits come in three poses; the seven display states fold onto them (plan 4.2).
export type Pose = 'calm' | 'tense' | 'shaken'

const poses: Record<string, Pose> = {
  CALM: 'calm',
  DEFENSIVE: 'tense',
  NERVOUS: 'tense',
  EVADING: 'tense',
  PRESSURED: 'shaken',
  PARTIAL_CONFESSION: 'shaken',
  CONFESSION: 'shaken',
}

const stateLabels: Record<string, string> = {
  CALM: '平静',
  DEFENSIVE: '戒备',
  NERVOUS: '紧张',
  PRESSURED: '动摇',
  EVADING: '回避中',
  CONFESSION: '已完整承认',
  PARTIAL_CONFESSION: '部分承认',
}

export function stateLabel(displayState: string): string {
  return stateLabels[displayState] ?? displayState
}

export function poseFor(displayState: string): Pose {
  return poses[displayState] ?? 'calm'
}

// Portrait files per case, NPC and pose under public/art/. Missing poses fall back to calm,
// and cases or NPCs without art fall back to the CSS stand-in.
const portraits: Record<string, Record<string, Partial<Record<Pose, string>>>> = {
  case_001: {
    NPC01: {
      calm: `${ART_BASE}npc01_calm.webp`,
      tense: `${ART_BASE}npc01_tense.webp`,
      shaken: `${ART_BASE}npc01_shaken.webp`,
    },
    NPC02: {
      calm: `${ART_BASE}npc02_calm.webp`,
      tense: `${ART_BASE}npc02_tense.webp`,
      shaken: `${ART_BASE}npc02_shaken.webp`,
    },
    NPC03: {
      calm: `${ART_BASE}npc03_calm.webp`,
      tense: `${ART_BASE}npc03_tense.webp`,
      shaken: `${ART_BASE}npc03_shaken.webp`,
    },
    NPC04: {
      calm: `${ART_BASE}npc04_calm.webp`,
      tense: `${ART_BASE}npc04_tense.webp`,
      shaken: `${ART_BASE}npc04_shaken.webp`,
    },
  },
}

/** The portrait for this case and state, the calm one when the pose is missing, or null
 *  when the case or person has no art yet. */
export function portraitFor(
  caseId: string | null | undefined,
  npcId: string,
  displayState = 'CALM',
): string | null {
  if (!caseId) return null
  const set = portraits[caseId]?.[npcId]
  return set?.[poseFor(displayState)] ?? set?.calm ?? null
}

const AUDIO_BASE = `${import.meta.env.BASE_URL}audio/`

export const audioFiles = {
  // Kenney RPG Audio and Interface Sounds (CC0)
  door: `${AUDIO_BASE}doorOpen_2.ogg`,
  page: `${AUDIO_BASE}bookFlip2.ogg`,
  hover: `${AUDIO_BASE}click_001.ogg`,
  interviewStart: `${AUDIO_BASE}click_005.ogg`,
  pickerHover: `${AUDIO_BASE}click_002.ogg`,
  challenge: `${AUDIO_BASE}challenge_hit.wav`,
  delivery: `${AUDIO_BASE}sfx_evidence.mp3`,
  evidence: `${AUDIO_BASE}sfx_evidence.mp3`,
  impact: `${AUDIO_BASE}sfx_impact.mp3`,
  verdict: `${AUDIO_BASE}sfx_verdict.mp3`,
  rain: `${AUDIO_BASE}ambient_rain.mp3`,
  thunder: `${AUDIO_BASE}ambient_thunder.wav`,
} as const

export type SfxKind = Exclude<keyof typeof audioFiles, 'rain' | 'thunder'>

const endings: Record<string, Record<string, string>> = {
  case_001: {
    CORRECT: `${ART_BASE}ending_correct.webp`,
    PARTIALLY_CORRECT: `${ART_BASE}ending_partial.webp`,
    INCORRECT: `${ART_BASE}ending_incorrect.webp`,
  },
}

export function endingArtFor(caseId: string | null | undefined, category: string): string | null {
  if (!caseId) return null
  return endings[caseId]?.[category] ?? null
}

export type CaseMode = '3d' | '2d'

export interface CaseCharacterPreview {
  id: string
  name: string
  role: string
  portrait: string | null
}

export interface CaseDossierMeta {
  caseId: string
  caseCode: string
  coverImage: string | null
  coverFallback: string
  location: string
  difficulty: number
  estimatedMinutes: number
  mode: CaseMode
  tags: string[]
  characters: CaseCharacterPreview[]
}

type CaseDefaultMeta = Omit<CaseDossierMeta, 'caseId' | 'caseCode'>

const defaultCaseMeta: CaseDefaultMeta = {
  coverImage: null,
  coverFallback:
    'radial-gradient(ellipse 48% 42% at 68% 30%, color-mix(in srgb, var(--tm-paper) 12%, transparent), transparent 72%), linear-gradient(165deg, var(--tm-cork-elevated) 0%, var(--tm-ink) 92%)',
  location: '未知案发现场',
  difficulty: 3,
  estimatedMinutes: 30,
  mode: '2d',
  tags: ['2D本格', 'AI审讯'],
  characters: [],
}

// Public-only lobby metadata per published case. Never store plot answers, clues, or spoilers.
const caseMetaTable: Record<string, CaseDefaultMeta> = {
  case_001: {
    coverImage: `${ART_BASE}cover_rainy_institute.webp`,
    coverFallback:
      'radial-gradient(ellipse 46% 38% at 72% 18%, color-mix(in srgb, var(--tm-amber) 28%, transparent), transparent 72%), linear-gradient(165deg, var(--tm-cork-elevated) 0%, var(--tm-ink) 88%)',
    location: '澄明研究所',
    difficulty: 4,
    estimatedMinutes: 45,
    mode: '3d',
    tags: ['3D现场', 'AI审讯', '密室推理'],
    characters: [
      { id: 'NPC01', name: '沈砚', role: '副研究员', portrait: `${ART_BASE}npc01_calm.webp` },
      { id: 'NPC02', name: '许岚', role: '档案管理员', portrait: `${ART_BASE}npc02_calm.webp` },
      { id: 'NPC03', name: '周启', role: '值班工程师', portrait: `${ART_BASE}npc03_calm.webp` },
      { id: 'NPC04', name: '林澄', role: '研究助理', portrait: `${ART_BASE}npc04_calm.webp` },
    ],
  },
  case_002: {
    coverImage: null,
    coverFallback:
      'radial-gradient(ellipse 52% 40% at 28% 72%, color-mix(in srgb, var(--tm-amber) 22%, transparent), transparent 70%), radial-gradient(ellipse 42% 32% at 80% 24%, color-mix(in srgb, var(--tm-paper) 12%, transparent), transparent 74%), linear-gradient(155deg, var(--tm-cork-elevated) 0%, var(--tm-surface) 52%, var(--tm-ink) 100%)',
    location: 'K79次列车',
    difficulty: 3,
    estimatedMinutes: 30,
    mode: '2d',
    tags: ['2D本格', 'AI审讯', '列车密室'],
    characters: [
      { id: 'NPC01', name: '顾言', role: '列车乘务长', portrait: null },
      { id: 'NPC02', name: '温静', role: '随车文物修复师', portrait: null },
      { id: 'NPC03', name: '裴牧', role: '古董商乘客', portrait: null },
    ],
  },
}

function formatCaseCode(caseId: string): string {
  const normalized = caseId.trim().replace(/[_-]+/g, ' ').toUpperCase()
  return normalized || 'CASE FILE'
}

function clampDifficulty(value: number | null | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(1, Math.min(5, Math.round(value)))
}

function normalizeMinutes(value: number | null | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return fallback
  return Math.round(value)
}

function resolveMode(caseId: string, baseMode: CaseMode, tags: string[]): CaseMode {
  if (caseId in caseMetaTable) return baseMode
  return tags.some((tag) => /3d/i.test(tag)) ? '3d' : baseMode
}

/** Public-only dossier metadata for the lobby, with server CaseSummary fields merged over defaults. */
export function caseMetaFor(
  caseIdOrSummary: string | Partial<CaseSummary> | null | undefined,
  summary?: Partial<CaseSummary> | null,
): CaseDossierMeta {
  const server =
    typeof caseIdOrSummary === 'object' && caseIdOrSummary !== null ? caseIdOrSummary : summary
  const caseId = typeof caseIdOrSummary === 'string' ? caseIdOrSummary : (server?.case_id ?? '')
  const base = caseMetaTable[caseId] ?? defaultCaseMeta
  const serverTags = Array.isArray(server?.tags)
    ? server.tags.map((tag) => tag.trim()).filter(Boolean)
    : []
  const tags = serverTags.length ? serverTags : [...base.tags]
  const location = server?.location?.trim() || base.location

  return {
    caseId,
    caseCode: formatCaseCode(caseId),
    coverImage: base.coverImage,
    coverFallback: base.coverFallback,
    location,
    difficulty: clampDifficulty(server?.difficulty, base.difficulty),
    estimatedMinutes: normalizeMinutes(server?.estimated_minutes, base.estimatedMinutes),
    mode: resolveMode(caseId, base.mode, tags),
    tags,
    characters: base.characters.map((character) => ({ ...character })),
  }
}
