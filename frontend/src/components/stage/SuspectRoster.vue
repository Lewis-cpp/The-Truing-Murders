<script setup lang="ts">
import { computed, reactive } from 'vue'
import { ElButton, ElCard, ElTag } from 'element-plus'
import { portraitFor, stateLabel } from '../../assets/stageManifest'
import { useGameStore } from '../../stores/game'

const game = useGameStore()
const actions = computed(() => game.view?.session.available_actions ?? [])
const failed = reactive<Record<string, boolean>>({})

function avatar(npcId: string, displayState: string): string | null {
  const caseId = game.view?.session.case_id
  if (!caseId || failed[`${caseId}:${npcId}`]) return null
  return portraitFor(caseId, npcId, displayState)
}
</script>

<template>
  <ElCard header="人物名录">
    <ul data-testid="npc-list" class="npcs">
      <li
        v-for="npc in game.view?.npcs"
        :key="npc.npc_id"
        class="npc"
        :data-testid="`npc-${npc.npc_id}`"
      >
        <span class="avatar" aria-hidden="true">
          <img
            v-if="avatar(npc.npc_id, npc.display_state)"
            :src="avatar(npc.npc_id, npc.display_state)!"
            alt=""
            decoding="async"
            @error="failed[`${game.view?.session.case_id}:${npc.npc_id}`] = true"
          />
          <span v-else class="initial">{{ npc.name.slice(0, 1) }}</span>
        </span>
        <div class="info">
          <strong>{{ npc.name }}</strong> · {{ npc.public_identity }}
        </div>
        <ElTag size="small">{{ stateLabel(npc.display_state) }}</ElTag>
        <ElButton
          v-if="!npc.is_active"
          size="small"
          :data-testid="`talk-${npc.npc_id}`"
          :disabled="!actions.includes('SET_INTERROGATION') || game.busy"
          @click="game.talk(npc.npc_id)"
        >
          审讯
        </ElButton>
      </li>
    </ul>
  </ElCard>
</template>

<style scoped>
.npcs {
  list-style: none;
  padding: 0;
  display: grid;
  gap: 10px;
}
.avatar {
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border-radius: 50%;
  overflow: hidden;
  border: 1px solid var(--tm-border);
  background: var(--tm-ink);
  display: grid;
  place-items: center;
}
.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 18%;
}
.initial {
  font-family: 'Songti SC', 'Noto Serif SC', serif;
  color: var(--tm-text-muted);
}
.info {
  flex: 1;
  min-width: 140px;
}
</style>
