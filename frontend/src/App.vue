<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import NightGame from './night/Night.vue'

const classic = /^\/classic\/?$/.test(window.location.pathname)
const ClassicGame = defineAsyncComponent(() => import('./views/GameView.vue'))
</script>

<template>
  <ClassicGame v-if="classic" />
  <NightGame v-else />
</template>
