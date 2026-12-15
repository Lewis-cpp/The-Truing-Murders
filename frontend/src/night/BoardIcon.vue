<script setup lang="ts">
const paths = {
  menu: 'm14 6-6 6 6 6',
  lamp: 'M9 18v-1c0-1.7-4-3.6-4-8a7 7 0 0 1 14 0c0 4.4-4 6.3-4 8v1zm1 4h4m-2-5v-6m-2-1 2 1 2-1',
  settings:
    'm9.9 2-.6 2.3-2 .9L5.2 4 3 7l1.4 1.9-.6 2L1.6 12l1 3.6 2.4.1 1.4 1.8L6 20l3.5 1.6 1.4-2h2.2l1.4 2L18 20l-.4-2.5 1.4-1.8 2.4-.1 1-3.6-2.2-1.1-.6-2L21 7l-2.2-3-2.1 1.2-2-.9L14.1 2ZM8.5 12a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0',
  history: 'M2 10a10 10 0 1 1 2 9M2 4v6h6m4-3v6l4 2',
  search: 'M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm6 14 6 6',
  book: 'M4 2h11l5 5v15H4Zm10 0v6h6M8 12h8m-8 4h6',
  phone: 'm3 3 4-1 3 5-2 3q1.5 4.3 6 6l3-2 5 3-1 4q-1.6 2-7.8-1.1Q4 14.8 2.6 7.5 2 5 3 3Z',
  image: 'M2 3h20v18H2Zm0 13 6-6 6 6 3-3 5 5M16 7a1.4 1.4 0 1 0 0 2.8A1.4 1.4 0 0 0 16 7',
  audio: 'M2 9v6m4-10v14m4-11v8m4-14v20m4-16v12m4-8v4',
  mail: 'M2 4h20v16H2Zm0 0 10 9L22 4',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6',
}
defineProps<{ name: keyof typeof paths }>()
</script>
<template>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    width="1.16em"
    height="1.16em"
    stroke-linejoin="round"
    stroke-linecap="round"
    aria-hidden="true"
  >
    <path :d="paths[name]" />
  </svg>
</template>
