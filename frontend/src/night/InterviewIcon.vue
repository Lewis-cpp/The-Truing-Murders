<script setup lang="ts">
const d = {
  back: 'M15 5l-7 7 7 7',
  hint: 'M9 18c0-3.2-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5.8-4 9zm1 3h4M12 17v-6l-2.5-2m2.5 2 2.5-2',
  file: 'M2 19.5V4h7l2.5 3H22v12.5H2zm0-10h20',
  testimony: 'M4 3h16v14H9l-5 4zM8 7h8M8 10.5h8M8 14h5',
  timeline:
    'M3 12h5m8 0h5M3 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6M21 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4',
  people: 'M12 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10M3 22a9 8 0 0 1 18 0z',
  question:
    'M5 18 3 22l6-2c7.5 2 13-3.5 13-9 0-5-4.5-9-10-9S2 6 2 11c0 2.5 1 5 3 7zM8 11h.2m3.8 0h.2m3.8 0h.2',
  challenge: 'M2 20 12 3l10 17H2zM12 9v5m0 2.5v.3',
  close: 'M5 5l14 14M5 19 19 5',
}
defineProps<{ name: keyof typeof d }>()
</script>
<template>
  <svg
    width="1.25em"
    height="1.25em"
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    stroke-width="1.55"
    stroke-linejoin="round"
    stroke-linecap="round"
  >
    <path :d="d[name]" />
  </svg>
</template>
