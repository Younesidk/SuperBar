<script lang="ts">
  import { pathOf, type Paint } from './city';

  /** `high` over the walls and 3 px down into them. It takes any width without anything on it getting thicker. */
  const { paint, w, high }: { paint: readonly Paint[]; w: number; high: number } = $props();
</script>

<svg width={w} height={high + 3} viewBox="0 0 {w} {high + 3}" preserveAspectRatio="none">
  {#each paint as { tone, points }, i (i)}<path class={tone} d={pathOf(points, high)} />{/each}
</svg>

<style>
  svg {
    display: block;
    width: 100%;
  }

  .wall {
    fill: var(--sky-wall);
    transition: fill 160ms linear;
  }

  .cap {
    fill: var(--sky-cap);
    transition: fill 160ms linear;
  }

  .glass {
    fill: var(--sky-glass);
  }
</style>
