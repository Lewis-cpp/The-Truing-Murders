<script setup lang="ts">
// [M] blueprint of the floor with live position and teleports to open rooms, beside the
// keyboard-friendly survey list. Without WebGL it is always shown and is the whole stage.
import { computed, nextTick, ref, watch } from 'vue'
import { ElButton } from 'element-plus'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'
import { DOORS, HALL, NPCS, ROOMS, REGION_LABELS } from '../../world3d/floorplan'
import ScenePanel from '../investigation/ScenePanel.vue'

const game = useGameStore()
const stage = useStageStore()
const el = ref<HTMLElement | null>(null)
const visible = computed(() => !stage.world3d || stage.floorplanOpen)
const open = computed(() => new Set((game.view?.scenes ?? []).map((s) => s.scene_id)))
const scenes = computed(() =>
  (game.view?.scenes ?? []).map((scene) => ({
    id: scene.scene_id,
    name: scene.name,
    // Rooms not investigated yet carry the amber dot.
    fresh: !scene.visited,
    done: scene.actions.filter((action) => action.completed).length,
    total: scene.actions.length,
  })),
)
const present = computed(() => new Set((game.view?.npcs ?? []).map((n) => n.npc_id)))
const heading = computed(() => (-stage.player.yaw * 180) / Math.PI)
const panelLabel = computed(() => (stage.world3d ? '研究所平面图 · 勘查记录' : '勘查记录'))

function rectProps(r: { minX: number; maxX: number; minZ: number; maxZ: number }) {
  return { x: r.minX, y: r.minZ, width: r.maxX - r.minX, height: r.maxZ - r.minZ }
}

function teleport(id: string) {
  if (stage.world3d && open.value.has(id)) stage.requestTeleport(id)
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
    <div class="plan-body">
      <svg
        v-if="stage.world3d"
        class="blueprint"
        viewBox="-11.8 -10.2 23.6 20.4"
        role="img"
        aria-label="平面图：点击已开放的房间可直接前往门口"
      >
        <rect v-bind="rectProps(HALL)" class="hall" />
        <g v-for="room in ROOMS" :key="room.id">
          <rect
            v-bind="rectProps(room.rect)"
            class="room"
            :data-open="open.has(room.id) || undefined"
            :data-here="stage.region === room.id || undefined"
            @click="teleport(room.id)"
          />
          <text
            :x="(room.rect.minX + room.rect.maxX) / 2"
            :y="(room.rect.minZ + room.rect.maxZ) / 2"
            class="label"
          >
            {{ open.has(room.id) ? REGION_LABELS[room.id] : `🔒 ${REGION_LABELS[room.id]}` }}
          </text>
        </g>
        <rect
          v-for="door in DOORS"
          :key="door.id"
          :x="door.x - 0.68"
          :y="door.z - 0.18"
          width="1.36"
          height="0.36"
          class="door"
          :data-open="open.has(door.sceneId) || undefined"
        />
        <circle
          v-for="n in NPCS.filter((n) => present.has(n.npcId))"
          :key="n.npcId"
          :cx="n.x"
          :cy="n.z"
          r="0.32"
          class="npc"
        />
        <g :transform="`translate(${stage.player.x} ${stage.player.z}) rotate(${heading})`">
          <path d="M0 -1.5 L0.95 0.1 L-0.95 0.1 Z" class="cone" />
          <circle r="0.36" class="you" />
        </g>
      </svg>
      <div class="survey">
        <nav class="scene-tabs" aria-label="已开放场景">
          <button
            v-for="scene in scenes"
            :key="scene.id"
            type="button"
            class="scene-tab"
            :data-testid="`scene-tab-${scene.id}`"
            :aria-pressed="stage.sceneId === scene.id"
            @click="stage.showScene(scene.id)"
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
          v-if="stage.world3d && stage.sceneId"
          size="small"
          :data-testid="`teleport-${stage.sceneId}`"
          @click="teleport(stage.sceneId)"
        >
          前往{{ scenes.find((s) => s.id === stage.sceneId)?.name }}门口
        </ElButton>
      </div>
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
  stroke: var(--tm-amber);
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
</style>
