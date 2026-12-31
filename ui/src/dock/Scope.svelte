<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Dock } from '$design/dock.svelte';
  import { springs, toLinear, type SpringSpec } from '$design/spring';

  /** Islands stand in here. A theme's stylesheet reaches this far and no further, so several can be on one page. */
  const { dock, children }: { dock: Dock; children: Snippet } = $props();

  const theme = $derived(dock.theme);
  /** Islands' own springs are in tokens.css. */
  const curve = (spec: SpringSpec, known: SpringSpec) => {
    if (spec.period === known.period && spec.ratio === known.ratio) return null;
    const { duration, easing } = toLinear(spec);
    return `${duration}ms ${easing}`;
  };
</script>

<div
  class="scope"
  data-theme={theme.id}
  style:--row="{theme.geometry.row}px"
  style:--spring-slide={curve(theme.motion.slide, springs.slide)}
  style:--spring-nudge={curve(theme.motion.nudge, springs.nudge)}
>
  {#if theme.Backdrop}<div data-part="backdrop"><theme.Backdrop {dock} /></div>{/if}
  {@render children()}
</div>
