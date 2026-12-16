<script setup lang="ts">
import { P, useNight } from './game'
import { useBoardHover } from './boardHover'

const g = useNight()
const hover = useBoardHover()
// The corridor spans the full width, including the two entrances at its ends.
const rooms = [
  { p: 0, shape: 'M17 17H332V113H17Z' },
  { p: 2, shape: 'M345 17H662V113H345Z' },
  { p: 1, shape: 'M17 121H662V180H17Z' },
  { p: 3, shape: 'M131 189H548V270H131Z' },
]
</script>

<template>
  <div class="board-plan">
    <div class="plan-drawing">
      <svg
        class="architecture"
        viewBox="0 0 680 288"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
      >
        <g stroke-linejoin="round">
          <!-- Exterior double walls and two open fire corridors -->
          <path d="M9 132V8H670V132M10 171V279H670V171M18 132V17H661V132M18 171V270H661V171" />
          <rect x="4" y="132" width="19" height="39" />
          <rect x="655" y="132" width="20" height="39" />
          <path d="M10 132V171M18 132V171M660 132V171M670 132V171M332 9V113M345 9V113" />
          <!-- Partitions, wall reveals and door swing arcs -->
          <path d="M18 113H274V121H18M307 121V113H368V121ZM403 113V121H661M403 113H661" />
          <path
            d="M274 121A33 33 0 0 1 307 88V121M368 121V86A35 35 0 0 1 403 121"
            stroke-width="1.3"
          />
          <path
            d="M18 180H317V189H18M350 180H661M661 189H350ZM122 189V270M131 189V270M548 189V270M557 189V270"
          />
          <path d="M317 180A33 33 0 0 0 350 213V180" stroke-width="1.3" />
          <g stroke-width="1.1">
            <path
              d="M39 17V30H18M640 17V30H661M48 113V121M537 113V121M604 180V189M576 113V121M69 180V189"
            />
            <path
              v-for="x in [128, 249, 414, 531]"
              :key="x"
              :d="'M' + x + ' 8v9l35 0v-9M' + x + ' 12h35'"
            />
            <path
              v-for="x in [193, 334, 463]"
              :key="x"
              :d="'M' + x + ' 270v9l33 0v-9M' + x + ' 274h33'"
            />
          </g>
        </g>
      </svg>
      <button
        v-for="room in rooms"
        :key="room.p"
        type="button"
        class="room-button"
        :class="'room-' + room.p"
        :aria-current="g.s.room === room.p ? 'location' : undefined"
        :data-testid="'board-room-' + room.p"
        v-on="hover"
        @click="g.room(room.p)"
      >
        <svg class="room-light" viewBox="0 0 680 288" aria-hidden="true">
          <path
            :d="room.shape"
            stroke-width="2.8"
            fill="currentColor"
            fill-opacity=".12"
            stroke="currentColor"
          />
        </svg>
        <span>{{ P[room.p] }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.board-plan {
  color: #dfd0b4;
  background-color: #0b1015;
  background-image:
    linear-gradient(90deg, #9bafbf0b 1px, transparent 1px),
    linear-gradient(#9bafbf0b 1px, transparent 1px),
    linear-gradient(90deg, #9bafbf08 1px, transparent 1px),
    linear-gradient(#9bafbf08 1px, transparent 1px);
  background-size:
    8px 8px,
    8px 8px,
    40px 40px,
    40px 40px;
  border: 1px solid #af9e814d;
  border-radius: 3px;
  box-shadow: inset 0 0 50px #0006;
}
.plan-drawing {
  position: relative;
  margin: auto;
  width: min(60%, 790px);
  aspect-ratio: 680/288;
  container-type: inline-size;
}
.architecture,
.room-light {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.architecture {
  filter: drop-shadow(0 0 2px #d5b77c33);
}
.room-light {
  width: 100cqw;
  height: auto;
  left: calc(-1 * var(--x));
  top: calc(-1 * var(--y));
  opacity: 0;
  transition: opacity var(--tm-motion-duration);
  color: #f5b548;
  filter: drop-shadow(0 0 4px #ffc45173);
}
.room-0 {
  --x: 2.5cqw;
  --y: 2.5cqw;
  --w: 46.32cqw;
  --h: 14.12cqw;
}
.room-2 {
  --x: 50.735cqw;
  --y: 2.5cqw;
  --w: 46.62cqw;
  --h: 14.12cqw;
}
.room-1 {
  --x: 2.5cqw;
  --y: 17.8cqw;
  --w: 94.85cqw;
  --h: 8.68cqw;
}
.room-3 {
  --x: 19.26cqw;
  --y: 27.8cqw;
  --w: 61.32cqw;
  --h: 11.91cqw;
}
.room-button {
  position: absolute;
  left: var(--x);
  top: var(--y);
  width: var(--w);
  height: var(--h);
  font: 600 clamp(14px, 3.75cqw, 25px)/1.3 var(--song);
  padding: 0;
  letter-spacing: 0.05em;
  border: 0;
  color: #eee1ca;
  background: none;
}
.room-button span {
  position: relative;
  text-shadow: 0 2px 5px #000;
}
.room-button:is([aria-current], :hover, :focus-visible) .room-light {
  opacity: 1;
}
.room-button:is(:hover, :focus-visible) {
  color: #ffc465;
}
.plan-drawing:has(.room-button:is(:hover, :focus-visible))
  .room-button:not(:hover, :focus-visible)
  .room-light {
  opacity: 0;
}
@media (max-width: 850px) {
  .plan-drawing {
    width: 83%;
  }
}
@media (max-width: 580px) {
  .plan-drawing {
    width: 100%;
  }
  .room-1::before {
    content: '';
    position: absolute;
    inset: -5px 20%;
  }
}
</style>
