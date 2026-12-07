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

// Backdrops per stage. Every stage keeps its CSS gradient as an instant fallback
// behind or in place of raster art.
const backdropSpecs: Record<string, BackdropSpec> = {
  // Rainy institute at night, one amber emergency light high up.
  cover: {
    fallback:
      'radial-gradient(ellipse 40% 30% at 70% 12%, color-mix(in srgb, var(--tm-amber) 28%, transparent), transparent 70%), linear-gradient(180deg, #1a2230 0%, var(--tm-ink) 75%)',
    image: `${ART_BASE}cover_rainy_institute.webp`,
    position: '50% 35%',
    atmosphere: 'rain',
  },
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
}

export function backdropSpecFor(key: string): BackdropSpec {
  return backdropSpecs[key] ?? backdropSpecs.cover
}

export function backdropFor(key: string): string {
  return backdropSpecFor(key).fallback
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

// Portrait files per NPC and pose under public/art/. Missing poses fall back to calm,
// and NPCs without art yet fall back to the CSS stand-in.
const portraits: Record<string, Partial<Record<Pose, string>>> = {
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
}

/** The portrait for this state, the calm one when the pose is missing (the one-portrait
 *  fallback of plan 4.2), or null when the person has no art yet. */
export function portraitFor(npcId: string, displayState: string): string | null {
  const set = portraits[npcId]
  return set?.[poseFor(displayState)] ?? set?.calm ?? null
}

const AUDIO_BASE = `${import.meta.env.BASE_URL}audio/`

export const audioFiles = {
  evidence: `${AUDIO_BASE}sfx_evidence.mp3`,
  impact: `${AUDIO_BASE}sfx_impact.mp3`,
  verdict: `${AUDIO_BASE}sfx_verdict.mp3`,
  rain: `${AUDIO_BASE}ambient_rain.mp3`,
} as const

export type SfxKind = 'evidence' | 'impact' | 'verdict'

const endings: Record<string, string> = {
  CORRECT: `${ART_BASE}ending_correct.webp`,
  PARTIALLY_CORRECT: `${ART_BASE}ending_partial.webp`,
  INCORRECT: `${ART_BASE}ending_incorrect.webp`,
}

export function endingArtFor(category: string): string | null {
  return endings[category] ?? null
}
