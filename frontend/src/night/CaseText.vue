<script setup lang="ts">
import { computed } from 'vue'
import { caseText } from './caseText'

const props = defineProps<{ text: string }>()
const parts = computed(() => caseText(props.text))
</script>

<template>
  <span class="case-copy"
    ><template v-for="(part, i) in parts" :key="i"
      ><strong v-if="part.emphasis">{{ part.text }}</strong
      ><template v-else>{{ part.text }}</template></template
    ></span
  >
</template>

<style scoped>
.case-copy {
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
.case-copy strong {
  color: inherit;
  font-weight: 700;
  white-space: nowrap;
}
</style>
