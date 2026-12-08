<script setup lang="ts">
// [M] blueprint of the floor with live position and teleports to every room, beside the
// keyboard-friendly survey list. Without WebGL it is always shown and is the whole stage.
import { computed, nextTick, ref, watch } from 'vue'
import { ElButton } from 'element-plus'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'
import {
  DOORS,
  HALL,
  NPCS,
  ROOMS,
  REGION_LABELS,
  WORLD_CASE_ID,
  type RegionId,
} from '../../world3d/floorplan'
import ScenePanel from '../investigation/ScenePanel.vue'

const game = useGameStore()
const stage = useStageStore()
const el = ref<HTMLElement | null>(null)
const visible = computed(() => !stage.world3d || stage.floorplanOpen)
const scenes = computed(() =>
  (game.view?.scenes ?? []).map((scene) => ({
    id: scene.scene_id,
    name: scene.name,
    description: scene.description,
    // Rooms not investigated yet carry the amber dot.
    fresh: !scene.visited,
    done: scene.actions.filter((action) => action.completed).length,
    total: scene.actions.length,
  })),
)
const present = computed(() => new Set((game.view?.npcs ?? []).map((n) => n.npc_id)))
const heading = computed(() => (-stage.player.yaw * 180) / Math.PI)
const hasFloor = computed(() => game.view?.session.case_id === WORLD_CASE_ID)
const openSceneIds = computed(() => new Set(scenes.value.map((scene) => scene.id)))
const sceneById = computed(
  () => new Map((scenes.value ?? []).map((scene) => [scene.id, scene] as const)),
)
/** 2D 图纸里唯一一处“建议下一间”：第一间还没查完的开放房间。 */
const nextRoomId = computed(
  () => scenes.value.find((scene) => scene.total > 0 && scene.done < scene.total)?.id ?? null,
)
function isDone(id: string): boolean {
  const scene = sceneById.value.get(id)
  return Boolean(scene && scene.total > 0 && scene.done === scene.total)
}
/** 2D 图纸把四个头像画进各自房间角落；3D 仍用真实站位。 */
function npcSpot(index: number) {
  const room = ROOMS[index % ROOMS.length]
  return { x: room.rect.maxX - 1.25, z: room.rect.maxZ - 1.15 }
}
/** 2D 悬停/聚焦的档案抽页：贴在纸面下沿，不覆盖邻房。 */
const hoverRoomId = ref<string | null>(null)
const hoveredScene = computed(() =>
  hoverRoomId.value ? (sceneById.value.get(hoverRoomId.value) ?? null) : null,
)
const panelLabel = computed(() =>
  stage.world3d
    ? '研究所平面图 · 勘查记录'
    : hasFloor.value
      ? '研究所平面图 · 现场勘查'
      : '勘查记录',
)

function roomOpen(id: string) {
  return stage.world3d || openSceneIds.value.has(id)
}

function roomHere(id: RegionId) {
  return stage.world3d ? stage.region === id : stage.sceneId === id
}

function roomLabel(id: RegionId) {
  return roomOpen(id) ? REGION_LABELS[id] : `🔒 ${REGION_LABELS[id]}`
}

function roomAria(id: RegionId) {
  if (!roomOpen(id)) return `${REGION_LABELS[id]}尚未开放`
  return stage.world3d ? `前往${REGION_LABELS[id]}门口` : `切换至${REGION_LABELS[id]}勘查`
}

function rectProps(r: { minX: number; maxX: number; minZ: number; maxZ: number }) {
  return { x: r.minX, y: r.minZ, width: r.maxX - r.minX, height: r.maxZ - r.minZ }
}

function teleport(id: string) {
  if (stage.world3d) stage.requestTeleport(id)
}

function selectRoom(id: string) {
  if (stage.world3d) stage.requestTeleport(id)
  else if (openSceneIds.value.has(id)) stage.openRoom(id)
}

let returnTo: HTMLElement | null = null
watch(
  () => stage.floorplanOpen,
  (now) => {
    if (!stage.world3d) return
    if (now) {
      returnTo = document.activeElement as HTMLElement | null
      void nextTick(() => el.value?.focus())
    } else if (returnTo?.isConnected) returnTo.focus()
  },
)
</script>

<template>
  <section
    v-show="visible"
    id="floorplan"
    ref="el"
    class="floorplan tm-panel"
    :class="{ inline: !stage.world3d }"
    :aria-label="panelLabel"
    tabindex="-1"
    @keydown.esc="stage.floorplanOpen = false"
  >
    <header class="plan-head">
      <div>
        <p class="eyebrow">{{ panelLabel }}</p>
        <p class="intro">{{ game.view?.intro_text }}</p>
      </div>
      <ElButton
        v-if="stage.world3d"
        data-testid="close-floorplan"
        @click="stage.floorplanOpen = false"
      >
        收起 [M]
      </ElButton>
    </header>
    <div class="plan-body" :class="{ 'map-only': !stage.world3d }">
      <div v-if="!stage.world3d" class="sheet-mat" aria-hidden="true"></div>
      <svg
        v-if="stage.world3d || hasFloor"
        class="blueprint"
        :class="{ 'is-2d': !stage.world3d }"
        viewBox="-11.8 -10.2 23.6 20.4"
        role="group"
        :aria-label="
          stage.world3d
            ? '平面图：点击房间或按回车键可直接前往门口'
            : '平面图：点击已开放房间打开勘查窗口'
        "
      >
        <defs>
          <pattern
            id="map-hatch"
            patternUnits="userSpaceOnUse"
            width="0.5"
            height="0.5"
            patternTransform="rotate(45)"
          >
            <rect width="0.5" height="0.5" fill="rgba(138, 90, 36, 0.04)" />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="0.5"
              stroke="rgba(138, 90, 36, 0.22)"
              stroke-width="0.07"
            />
          </pattern>
        </defs>
        <rect v-bind="rectProps(HALL)" class="hall" />
        <template v-if="!stage.world3d">
          <line x1="-10.6" y1="0.05" x2="10.6" y2="0.05" class="hall-center" />
          <text x="-10.5" y="1.5" class="hall-name">中央走廊</text>
          <text x="-8.1" y="1.48" class="hall-sub">门禁联网 · 应急照明</text>
        </template>
        <g v-for="room in ROOMS" :key="room.id">
          <rect
            v-bind="rectProps(room.rect)"
            class="room"
            :data-open="roomOpen(room.id) || undefined"
            :data-locked="!roomOpen(room.id) || undefined"
            :data-here="roomHere(room.id) || undefined"
            :data-done="(!stage.world3d && isDone(room.id)) || undefined"
            :data-next="(!stage.world3d && nextRoomId === room.id) || undefined"
            :data-testid="`room-${room.id}`"
            :role="roomOpen(room.id) ? 'button' : undefined"
            :tabindex="roomOpen(room.id) ? 0 : undefined"
            :aria-label="roomOpen(room.id) ? roomAria(room.id) : undefined"
            @click="selectRoom(room.id)"
            @keydown.enter.prevent="selectRoom(room.id)"
            @keydown.space.prevent="selectRoom(room.id)"
            @mouseenter="hoverRoomId = room.id"
            @mouseleave="hoverRoomId = null"
            @focus="hoverRoomId = room.id"
            @blur="hoverRoomId = null"
          />
          <text
            :x="stage.world3d ? (room.rect.minX + room.rect.maxX) / 2 : room.rect.minX + 0.7"
            :y="stage.world3d ? (room.rect.minZ + room.rect.maxZ) / 2 : room.rect.minZ + 2.0"
            :text-anchor="stage.world3d ? 'middle' : 'start'"
            class="label"
            :class="{ 'is-2d-label': !stage.world3d }"
          >
            {{ stage.world3d ? roomLabel(room.id) : REGION_LABELS[room.id] }}
          </text>
          <template v-if="!stage.world3d">
            <text
              v-if="(sceneById.get(room.id)?.total ?? 0) > 0"
              class="room-progress"
              :x="room.rect.minX + 0.7"
              :y="room.rect.minZ + 3.0"
            >
              {{ sceneById.get(room.id)?.done ?? 0 }} /
              {{ sceneById.get(room.id)?.total ?? 0 }}
            </text>
            <g
              v-if="isDone(room.id)"
              class="room-stamp"
              :transform="`translate(${room.rect.maxX - 2.5},${room.rect.minZ + 1.15}) rotate(-6)`"
              aria-hidden="true"
            >
              <rect x="-1" y="-0.38" width="2" height="0.76" />
              <text y="-0.08" text-anchor="middle">已勘查</text>
            </g>
            <g
              v-if="nextRoomId === room.id"
              class="room-next-tag"
              :transform="`translate(${room.rect.minX + 0.7},${room.rect.maxZ - 1.05})`"
              aria-hidden="true"
            >
              <rect x="0" y="-0.36" width="2.7" height="0.76" rx="0.1" />
              <text x="1.2" y="-0.04" text-anchor="middle">建议下一间</text>
            </g>
            <g
              v-if="!roomOpen(room.id)"
              class="room-lock"
              :transform="`translate(${room.rect.maxX - 1.15},${room.rect.minZ + 1.15})`"
              aria-hidden="true"
            >
              <path d="M-0.22 -0.13 v-0.2 a0.22 0.22 0 0 1 0.44 0 v0.2" />
              <path d="M-0.33 -0.11 h0.66 v0.5 h-0.66 z" />
            </g>
          </template>
        </g>
        <rect
          v-for="door in DOORS"
          :key="door.id"
          :x="door.x - 0.68"
          :y="door.z - 0.18"
          width="1.36"
          height="0.36"
          class="door"
          :data-open="roomOpen(door.sceneId) || undefined"
        />
        <g v-if="stage.world3d">
          <circle
            v-for="n in NPCS.filter((n) => present.has(n.npcId))"
            :key="n.npcId"
            :cx="n.x"
            :cy="n.z"
            r="0.32"
            class="npc"
          />
        </g>
        <g v-else class="map-people" aria-hidden="true">
          <g
            v-for="(npc, i) in (game.view?.npcs ?? []).filter((n) => present.has(n.npc_id))"
            :key="npc.npc_id"
            :transform="`translate(${npcSpot(i).x},${npcSpot(i).z})`"
          >
            <circle r="0.4">
              <title>{{ npc.name }}</title>
            </circle>
            <text class="npc-initial" y="0.16" text-anchor="middle">
              {{ npc.name.slice(0, 1) }}
            </text>
          </g>
          <path class="cone" d="M-5.72 0.3 L-7.3 -3.2 L-4.14 -3.2 Z" />
          <g class="detective" transform="translate(-5.4,0.1)">
            <circle cx="0" cy="-0.34" r="0.2" />
            <path d="M-0.3 -0.12 h0.6 l0.16 0.82 h-0.92 z" />
          </g>
        </g>
        <g
          v-if="stage.world3d"
          :transform="`translate(${stage.player.x} ${stage.player.z}) rotate(${heading})`"
        >
          <path d="M0 -1.5 L0.95 0.1 L-0.95 0.1 Z" class="cone" />
          <circle r="0.36" class="you" />
        </g>
      </svg>
      <div v-if="!stage.world3d" class="map-titleblock" aria-hidden="true">
        <div class="tb-row">
          <span>图号 <b>TM-01</b></span
          ><span>比例 <b>1:100</b></span>
        </div>
        <div class="tb-scale"><i></i><span>0 — 5 m</span></div>
        <div class="tb-row tb-compass"><b>N</b><span>绘制 现场调查组</span></div>
      </div>
      <div v-if="!stage.world3d && hoveredScene" class="map-hover-strip" aria-hidden="true">
        <b>{{ hoveredScene.name }}</b>
        <span class="state">{{ hoveredScene.done }} / {{ hoveredScene.total }}</span>
        <span class="desc">{{ hoveredScene.description }}</span>
        <span class="go">
          {{ hoveredScene.total > hoveredScene.done ? '点击进入勘查 →' : '可复看勘查记录' }}
        </span>
      </div>
      <div v-if="stage.world3d" class="survey">
        <nav class="scene-tabs" aria-label="已开放场景">
          <button
            v-for="scene in scenes"
            :key="scene.id"
            type="button"
            class="scene-tab"
            :data-testid="`scene-tab-${scene.id}`"
            :aria-pressed="stage.sceneId === scene.id"
            @click="selectRoom(scene.id)"
          >
            {{ scene.name }} {{ scene.done }}/{{ scene.total }}
            <template v-if="scene.fresh">
              <span class="dot" aria-hidden="true" />
              <span class="sr-only">（未调查）</span>
            </template>
          </button>
        </nav>
        <ScenePanel />
        <ElButton
          v-if="stage.sceneId"
          size="small"
          :data-testid="`teleport-${stage.sceneId}`"
          @click="teleport(stage.sceneId)"
        >
          前往{{ scenes.find((s) => s.id === stage.sceneId)?.name }}门口
        </ElButton>
      </div>
      <div v-else-if="!hasFloor" class="locations" data-testid="location-list">
        <p class="locations-hint">该案件没有楼层平面图，请选择地点进入勘查窗口。</p>
        <button
          v-for="scene in scenes"
          :key="scene.id"
          type="button"
          class="location"
          :data-testid="`location-${scene.id}`"
          @click="stage.openRoom(scene.id)"
        >
          <span class="location-head">
            <span class="location-name">{{ scene.name }}</span>
            <span class="location-progress">{{ scene.done }}/{{ scene.total }}</span>
            <span v-if="scene.fresh" class="dot" aria-hidden="true" />
          </span>
          <span class="location-desc">{{ scene.description }}</span>
        </button>
      </div>
    </div>
    <div v-if="!stage.world3d" class="map-legend" aria-hidden="true">
      <span><i class="k-done"></i>已勘查</span>
      <span><i class="k-next"></i>待查</span>
      <span><i class="k-lock"></i>锁定</span>
      <span><i class="k-door"></i>门禁</span>
    </div>
  </section>
</template>

<style scoped>
.floorplan {
  position: fixed;
  top: 72px;
  left: 14px;
  bottom: 72px;
  z-index: 1450;
  box-sizing: border-box;
  width: min(980px, calc(100vw - 28px));
  overflow-y: auto;
  display: grid;
  align-content: start;
  gap: 12px;
  box-shadow: 0 18px 48px rgb(0 0 0 / 55%);
}
/* Without WebGL the survey sits in the page flow instead of floating over the world. */
.floorplan.inline {
  position: static;
  width: auto;
  max-width: 720px;
  margin-top: auto;
  box-shadow: none;
  overflow: visible;
}
.plan-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}
.intro {
  margin: 4px 0 0;
}
.plan-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
}
.inline .plan-body {
  grid-template-columns: minmax(0, 1fr);
}
.plan-body.map-only {
  grid-template-columns: minmax(0, 1fr);
}
@media (max-width: 760px) {
  .plan-body {
    grid-template-columns: minmax(0, 1fr);
  }
}
.blueprint {
  width: 100%;
  height: auto;
  background: var(--tm-ink);
  border: 1px solid var(--tm-border);
  border-radius: 4px;
}
.blueprint.is-2d {
  max-width: 720px;
  margin-inline: auto;
}
.locations {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.locations-hint {
  margin: 0;
  color: var(--tm-text-muted);
  font-size: 0.85rem;
}
.location {
  width: 100%;
  min-height: 44px;
  padding: 12px 14px;
  display: grid;
  gap: 6px;
  text-align: left;
  border: 1px solid var(--tm-border);
  border-radius: 8px;
  background: var(--tm-cork-elevated);
  color: var(--tm-paper);
  font: inherit;
  cursor: pointer;
  transition:
    border-color var(--tm-motion-duration),
    transform var(--tm-motion-duration);
}
.location:hover {
  border-color: var(--tm-amber);
  transform: translateY(-1px);
}
.location-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.location-name {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  font-size: 1.05rem;
}
.location-progress {
  margin-left: auto;
  color: var(--tm-amber);
  font-variant-numeric: tabular-nums;
}
.location-desc {
  color: var(--tm-text-muted);
  font-size: 0.85rem;
  line-height: 1.5;
}
/* The board already carries the case briefing; repeating it above the map adds noise. */
.floorplan.inline .intro {
  display: none;
}
.room[data-locked] {
  fill: transparent;
  stroke-dasharray: 0.3 0.2;
  cursor: default;
}
.hall {
  fill: color-mix(in srgb, var(--tm-paper) 6%, transparent);
  stroke: var(--tm-border);
  stroke-width: 0.08;
}
.room {
  fill: color-mix(in srgb, var(--tm-crimson) 10%, transparent);
  stroke: var(--tm-border);
  stroke-width: 0.1;
}
.room[data-open] {
  fill: color-mix(in srgb, var(--tm-amber) 10%, transparent);
  cursor: pointer;
}
.room[data-here] {
  fill: color-mix(in srgb, var(--tm-amber) 22%, transparent);
  stroke: var(--tm-amber);
  stroke-width: 0.2;
}
.room:focus {
  outline: none;
}
.room:focus-visible {
  stroke: var(--tm-amber);
  stroke-width: 0.24;
  outline: none;
}
.label {
  fill: var(--tm-paper);
  font-size: 0.9px;
  text-anchor: middle;
  dominant-baseline: middle;
  pointer-events: none;
}
.door {
  fill: var(--tm-crimson-text);
}
.door[data-open] {
  fill: var(--tm-amber);
}
.npc {
  fill: var(--tm-text-muted);
}
.you {
  fill: var(--tm-amber);
}
.cone {
  fill: color-mix(in srgb, var(--tm-amber) 45%, transparent);
}
.survey {
  display: grid;
  align-content: start;
  gap: 10px;
}
.survey :deep(.survey) {
  margin: 0;
}

/* ---------- 2D 档案蓝图：整张纸 + 手写层级 + 墨线 ---------- */
.floorplan.inline {
  --map-hand: 'Kaiti SC', 'STKaiti', 'KaiTi', '楷体', 'Songti SC', serif;
  --map-ink: #3f3629;
  --map-ink-soft: #6a5c46;
  --map-amber-ink: #8a5a24;
  --map-red-ink: var(--tm-crimson-ink);
  position: relative;
  width: 100%;
  max-width: 940px;
  margin: 0 auto;
  padding: 34px 0 0;
  background: none;
  border: 0;
  box-shadow: none;
  overflow: visible;
}
.floorplan.inline .plan-head {
  position: absolute;
  top: 8px;
  left: 16px;
  z-index: 4;
  display: block;
  width: max-content;
  max-width: 92%;
  margin: 0;
  padding: 8px 20px;
  transform: rotate(-1.2deg);
  background: linear-gradient(180deg, rgb(214 196 158 / 96%), rgb(190 169 129 / 96%));
  border: 1px solid rgb(120 100 68 / 35%);
  border-radius: 0;
  box-shadow: 0 9px 20px rgb(0 0 0 / 35%);
}
.floorplan.inline .plan-head .eyebrow {
  margin: 0;
  font-family: var(--map-hand);
  font-size: 19px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--map-ink);
}
.floorplan.inline .plan-body.map-only {
  position: relative;
  display: block;
  width: 100%;
  max-width: none;
  margin: 0 auto;
  padding: 0;
  aspect-ratio: 660 / 500;
}

/* 纸面：纹理 + 撕边 + 投影 */
.sheet-mat {
  position: absolute;
  inset: 0;
  z-index: 0;
  background: url('/art/paper_map.webp') center / cover no-repeat;
  clip-path: polygon(
    0.5% 1%,
    0.3% 6%,
    0.6% 13%,
    0.2% 22%,
    0.7% 31%,
    0.3% 40%,
    0.8% 49%,
    0.4% 58%,
    0.9% 67%,
    0.3% 76%,
    0.7% 85%,
    0.2% 93%,
    0.6% 99%,
    2.5% 99.4%,
    8% 99.7%,
    16% 99.3%,
    25% 99.8%,
    34% 99.2%,
    43% 99.7%,
    52% 99.3%,
    61% 99.8%,
    70% 99.2%,
    79% 99.7%,
    88% 99.3%,
    96% 99.8%,
    99.3% 99.3%,
    99.5% 94%,
    99.1% 86%,
    99.7% 77%,
    99.2% 68%,
    99.6% 59%,
    99.1% 50%,
    99.8% 41%,
    99.2% 32%,
    99.7% 23%,
    99.3% 14%,
    99.8% 6%,
    99.4% 0.4%,
    96% 0.7%,
    89% 0.2%,
    80% 0.8%,
    71% 0.3%,
    62% 0.7%,
    53% 0.2%,
    44% 0.8%,
    35% 0.3%,
    27% 0.9%,
    18% 0.2%,
    10% 0.7%,
    3% 0.3%
  );
  filter: drop-shadow(0 18px 26px rgb(0 0 0 / 55%));
}
.sheet-mat::after {
  content: '';
  position: absolute;
  inset: 0;
  box-shadow:
    inset 0 0 42px rgb(96 74 42 / 22%),
    inset 0 0 3px rgb(70 52 30 / 40%);
}
/* 胶带：右上、左下 */
.floorplan.inline .plan-body.map-only::before,
.floorplan.inline .plan-body.map-only::after {
  content: '';
  position: absolute;
  z-index: 3;
  width: 92px;
  height: 22px;
  background: linear-gradient(180deg, rgb(206 188 151 / 82%), rgb(184 163 124 / 86%));
  border-right: 1px dashed rgb(255 255 255 / 35%);
  border-left: 1px dashed rgb(255 255 255 / 35%);
  box-shadow: 0 2px 6px rgb(0 0 0 / 28%);
}
.floorplan.inline .plan-body.map-only::before {
  top: -9px;
  right: 26px;
  transform: rotate(14deg);
}
.floorplan.inline .plan-body.map-only::after {
  left: 22px;
  bottom: -6px;
  transform: rotate(-6deg);
}

.blueprint.is-2d {
  position: absolute;
  inset: 8% 7% 11%;
  z-index: 1;
  background: transparent;
  border: 0;
  width: 86%;
  height: 81%;
  max-width: none;
  margin: 0;
  overflow: visible;
  mix-blend-mode: multiply;
}
.blueprint.is-2d .hall {
  fill: rgb(63 54 41 / 5%);
  stroke: rgb(63 54 41 / 18%);
  stroke-width: 0.05;
}
.blueprint.is-2d .hall-center {
  stroke: rgb(63 54 41 / 26%);
  stroke-width: 0.04;
  stroke-dasharray: 0.3 0.26;
}
.blueprint.is-2d .hall-name {
  font-family: var(--map-hand);
  font-size: 0.4px;
  font-weight: 700;
  fill: var(--map-ink-soft);
}
.blueprint.is-2d .hall-sub {
  font-family: 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
  font-size: 0.3px;
  fill: rgb(106 92 70 / 80%);
}
.blueprint.is-2d .room {
  fill: rgb(63 54 41 / 3%);
  stroke: rgb(63 54 41 / 50%);
  stroke-width: 0.06;
  cursor: pointer;
}
.blueprint.is-2d .room[data-next] {
  fill: url('#map-hatch');
  stroke: var(--map-amber-ink);
  stroke-width: 0.1;
}
.blueprint.is-2d .room[data-done] {
  fill: rgb(138 90 36 / 9%);
  stroke: var(--map-amber-ink);
  stroke-width: 0.13;
}
.blueprint.is-2d .room[data-locked] {
  fill: transparent;
  stroke: rgb(63 54 41 / 40%);
  stroke-dasharray: 0.32 0.2;
  cursor: default;
}
.blueprint.is-2d .label {
  font-family: var(--map-hand);
  font-size: 0.78px;
  font-weight: 700;
  letter-spacing: 0.05px;
  fill: var(--map-ink);
}
.blueprint.is-2d .room[data-locked] + .label {
  fill: var(--map-ink-soft);
}
.blueprint.is-2d .room-progress {
  font-family: 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
  font-size: 0.44px;
  letter-spacing: 0.01px;
  fill: var(--map-ink-soft);
}
.blueprint.is-2d .room-stamp rect {
  fill: color-mix(in srgb, var(--tm-crimson-ink) 4%, transparent);
  stroke: var(--map-red-ink);
  stroke-width: 0.05;
}
.blueprint.is-2d .room-stamp text {
  font-family: var(--map-hand);
  font-size: 0.46px;
  letter-spacing: 0.08px;
  fill: var(--map-red-ink);
}
.blueprint.is-2d .room-next-tag rect {
  fill: rgb(138 90 36 / 14%);
  stroke: var(--map-amber-ink);
  stroke-width: 0.04;
}
.blueprint.is-2d .room-next-tag text {
  font-family: 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
  font-size: 0.34px;
  letter-spacing: 0.03px;
  fill: var(--map-amber-ink);
}
.blueprint.is-2d .room-lock path {
  fill: none;
  stroke: rgb(63 54 41 / 60%);
  stroke-width: 0.055;
}
.blueprint.is-2d .door {
  fill: transparent;
  stroke: rgb(63 54 41 / 36%);
  stroke-width: 0.05;
  stroke-dasharray: 0.13 0.11;
}
.blueprint.is-2d .door[data-open] {
  fill: rgb(79 122 82 / 50%);
  stroke: #4f7a52;
  stroke-dasharray: none;
}
.blueprint.is-2d .map-people circle {
  fill: color-mix(in srgb, var(--tm-parchment) 85%, transparent);
  stroke: var(--map-ink);
  stroke-width: 0.05;
}
.blueprint.is-2d .npc-initial {
  font-family: var(--map-hand);
  font-size: 0.36px;
  font-weight: 700;
  fill: var(--map-ink);
}
.blueprint.is-2d .detective circle,
.blueprint.is-2d .detective path {
  fill: var(--map-ink);
  opacity: 0.82;
}
.blueprint.is-2d .cone {
  fill: rgb(138 90 36 / 14%);
}

/* 图签与图例：同一套纸面语言 */
.map-titleblock {
  position: absolute;
  right: 5%;
  bottom: 4.5%;
  z-index: 2;
  display: grid;
  gap: 4px;
  padding: 6px 9px;
  border: 1px solid rgb(63 54 41 / 32%);
  color: var(--map-ink-soft);
  font-family: 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
  font-size: 10px;
  line-height: 1.35;
  letter-spacing: 0.05em;
  font-variant-numeric: tabular-nums;
}
.map-titleblock .tb-row {
  display: flex;
  gap: 12px;
}
.map-titleblock b {
  color: var(--map-ink);
  font-weight: 600;
}
.map-titleblock .tb-scale {
  display: flex;
  align-items: center;
  gap: 6px;
}
.map-titleblock .tb-scale i {
  position: relative;
  width: 64px;
  height: 5px;
  border: 1px solid rgb(63 54 41 / 45%);
  border-top: 0;
}
.map-titleblock .tb-scale i::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 1px;
  background: rgb(63 54 41 / 45%);
}
.map-titleblock .tb-compass b {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border: 1px solid rgb(63 54 41 / 40%);
  border-radius: 50%;
  color: var(--map-red-ink);
  font-size: 9px;
}
.map-legend {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 14px;
  padding: 10px 14px 0;
  color: var(--tm-text-muted);
  font-size: 11.5px;
}
.map-legend span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.map-legend i {
  width: 13px;
  height: 10px;
  border-radius: 2px;
}
.map-legend .k-done {
  border: 1.5px solid var(--tm-amber);
  background: color-mix(in srgb, var(--tm-amber) 14%, transparent);
}
.map-legend .k-next {
  border: 1.5px solid var(--tm-amber);
  background: repeating-linear-gradient(
    45deg,
    color-mix(in srgb, var(--tm-amber) 32%, transparent) 0 2px,
    transparent 2px 5px
  );
}
.map-legend .k-lock {
  border: 1.5px dashed color-mix(in srgb, var(--tm-text-muted) 60%, transparent);
}
.map-legend .k-door {
  border: 1px solid rgb(201 184 150 / 50%);
  background: linear-gradient(90deg, #6ab27a 0 50%, var(--tm-crimson-solid) 50% 100%);
}

.map-hover-strip {
  position: absolute;
  left: 6%;
  bottom: 4.5%;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: 56%;
  padding: 7px 12px;
  border: 1px solid rgb(63 54 41 / 30%);
  background: color-mix(in srgb, var(--tm-parchment) 92%, transparent);
  box-shadow: 0 8px 18px rgb(0 0 0 / 25%);
  color: var(--map-ink-soft);
  font-size: 11.5px;
}
.map-hover-strip b {
  flex-shrink: 0;
  white-space: nowrap;
  color: var(--map-ink);
  font-family: var(--map-hand);
  font-size: 14px;
}
.map-hover-strip .state {
  flex-shrink: 0;
  white-space: nowrap;
  color: var(--map-amber-ink);
  font-variant-numeric: tabular-nums;
}
.map-hover-strip .desc {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.map-hover-strip .go {
  flex-shrink: 0;
  white-space: nowrap;
  margin-left: auto;
  color: var(--map-red-ink);
  font-weight: 700;
  white-space: nowrap;
}
.blueprint.is-2d .room:hover {
  stroke-width: 0.16;
}
.blueprint.is-2d .room[data-locked]:hover {
  stroke-width: 0.1;
}

@media (max-width: 1099px) {
  .floorplan.inline {
    max-width: 100%;
  }
  .floorplan.inline .plan-head .eyebrow {
    font-size: 16px;
  }
  .map-titleblock {
    font-size: 9px;
  }
}
</style>
