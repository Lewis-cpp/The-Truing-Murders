<script setup lang="ts">
import { useId } from 'vue'
import { detectiveMark } from '../../assets/stageManifest'

const inkFilter = useId()
</script>

<template>
  <div class="detective-mark" aria-hidden="true">
    <svg class="filter-definitions" width="0" height="0">
      <filter :id="inkFilter" color-interpolation-filters="sRGB">
        <!-- Show the original black ink as white and let the scene show through the paper. -->
        <feColorMatrix
          type="matrix"
          values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  -0.2126 -0.7152 -0.0722 0 1"
        />
        <feComponentTransfer>
          <feFuncA type="linear" slope="1.35" intercept="-0.15" />
        </feComponentTransfer>
      </filter>
    </svg>
    <img
      :src="detectiveMark"
      width="512"
      height="512"
      alt=""
      :style="{ filter: `url(#${inkFilter})` }"
    />
  </div>
</template>

<style scoped>
.detective-mark {
  position: relative;
  aspect-ratio: 1;
  overflow: hidden;
}
.filter-definitions,
img {
  position: absolute;
}
img {
  top: -23%;
  left: -16%;
  width: 132%;
  max-width: none;
  height: auto;
}
</style>
