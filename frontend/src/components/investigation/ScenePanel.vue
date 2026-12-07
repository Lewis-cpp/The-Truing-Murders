<script setup lang="ts">
import { computed } from 'vue'
import { ElButton } from 'element-plus'
import { useGameStore } from '../../stores/game'
import { useStageStore } from '../../stores/stage'

const game = useGameStore()
const stage = useStageStore()
const props = defineProps<{ actionsOnly?: boolean }>()
// On the 3D floor and inside the 2D room window the list opens the same inspection shell as
// using the prop in the world (with its "直接完成勘验" shortcut); without either it investigates
// at once.
function survey(sceneId: string, actionId: string) {
  if (stage.world3d || stage.roomSceneId) stage.inspect = { actionId, review: false }
  else void game.investigate(sceneId, actionId)
}

const canInvestigate = computed(
  () => game.view?.session.available_actions.includes('INVESTIGATE') ?? false,
)
</script>

<template>
  <div data-testid="scene-list" class="dock">
    <!-- One room on stage at a time; the others stay mounted so the HUD switch is instant. -->
    <section
      v-for="scene in game.view?.scenes"
      v-show="scene.scene_id === stage.sceneId"
      :key="scene.scene_id"
      :data-testid="`scene-${scene.scene_id}`"
      class="survey tm-panel"
      :aria-labelledby="`survey-${scene.scene_id}`"
    >
      <header v-if="!props.actionsOnly" class="head">
        <p class="eyebrow">本室勘查</p>
        <h2 :id="`survey-${scene.scene_id}`" class="room">{{ scene.name }}</h2>
        <span class="progress">
          {{ scene.actions.filter((a) => a.completed).length }}/{{ scene.actions.length }}
        </span>
      </header>
      <p v-if="!props.actionsOnly" class="description">{{ scene.description }}</p>
      <ul class="actions">
        <li
          v-for="action in scene.actions"
          :key="action.action_id"
          :data-done="action.completed ? 'true' : undefined"
        >
          <ElButton
            :data-testid="`action-${action.action_id}`"
            :data-completed="action.completed ? 'true' : undefined"
            :disabled="!canInvestigate || !action.enabled || game.busy"
            :aria-describedby="action.disabled_reason ? `reason-${action.action_id}` : undefined"
            @click="survey(scene.scene_id, action.action_id)"
          >
            {{ action.label }}
          </ElButton>
          <span v-if="action.completed" class="done">✓ 已调查</span>
          <span v-if="action.disabled_reason" :id="`reason-${action.action_id}`" class="reason">
            {{ action.disabled_reason }}
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
/* Pushed to the bottom of the stage so the room's light stays visible above it. */
.dock {
  margin-top: auto;
}
.head {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.room {
  margin: 0;
  font-size: 1.25rem;
  font-family: 'Songti SC', 'Noto Serif SC', serif;
}
.progress {
  margin-left: auto;
  color: var(--tm-amber);
  font-variant-numeric: tabular-nums;
}
.description {
  margin: 8px 0 12px;
  color: var(--tm-text-muted);
}
.actions {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}
.actions li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  padding-left: 10px;
  border-left: 2px solid var(--tm-border);
}
.actions li[data-done] {
  border-left-color: var(--tm-amber);
}
.done {
  color: var(--tm-amber);
  font-size: 0.85rem;
}
.reason {
  flex-basis: 100%;
  color: var(--tm-text-muted);
  font-size: 0.8rem;
}
</style>
