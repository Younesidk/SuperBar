<script lang="ts">
  import { onMount } from 'svelte';
  import type { Dock } from '$design/dock.svelte';
  import { acrossOf, upOf } from '$design/spring';
  import { Spring } from '$design/spring';
  import { LINE, TROUGH } from './sea';
  import { seaOf } from './pointer.svelte';

  /** The water between the islands. It is only seen where an island was taken out of the row, and it knows the pointer. */
  const { dock }: { dock: Dock } = $props();

  /** From the first to the last island on each side of the screen. */
  const groups = $derived.by(() => {
    const found = new Map<string, { zone: string; from: number; to: number }>();
    for (const { id, zone = 'center' } of dock.order) {
      const rect = dock.layout.rects.get(id);
      if (!rect) continue;
      const known = found.get(zone);
      found.set(zone, { zone, from: Math.min(known?.from ?? Infinity, rect.x), to: Math.max(known?.to ?? 0, rect.x + rect.w) });
    }
    return [...found.values()];
  });

  let root: HTMLElement;
  onMount(() => {
    const scope = root.closest<HTMLElement>('[data-theme]');
    if (!scope) return;
    const sea = seaOf(dock);
    const move = (event: PointerEvent) => sea.move(event.clientX - scope.getBoundingClientRect().left);
    const leave = () => sea.leave();
    scope.addEventListener('pointermove', move);
    scope.addEventListener('pointerleave', leave);
    return () => {
      scope.removeEventListener('pointermove', move);
      scope.removeEventListener('pointerleave', leave);
      sea.stop();
    };
  });

  $effect(() => {
    const busy = dock.openId !== null || dock.held !== null;
    const { close } = dock.theme.motion;
    // The water has to come to rest first.
    seaOf(dock).calm(busy, Math.max(...[acrossOf(close), upOf(close)].map((spec) => new Spring(spec, 0, 1).settle(0.01))));
  });
</script>

<div bind:this={root} aria-hidden="true">
  {#each groups as { zone, from, to } (zone)}
    {const long = $derived(Math.max(0, to - from) * 0.7)}
    {#each ['line', 'water'] as look (look)}
      {const high = $derived(TROUGH + (look === 'line' ? LINE : 0))}
      <i class={['tide-calm', look]} style:width="{long}px" style:height="{high}px" style:transform="translateX({from + 6}px)"></i>
      <i class={['tide-calm', look, 'right']} style:width="{long}px" style:height="{high}px" style:transform="translateX({to - 6}px)"></i>
    {/each}
  {/each}
</div>

<style>
  .tide-calm {
    position: absolute;
    bottom: 0;
    left: 0;
    border-top-left-radius: 40px 100%;
    background: var(--surface);
    corner-top-left-shape: scoop;
    pointer-events: none;
    transition: transform var(--spring-slide);
  }

  /* It hangs from its outer edge. The width jumps, and only the slide may show at the end of the row. */
  .right {
    right: 100%;
    left: auto;
    border-radius: 0 40px 0 0 / 0 100% 0 0;
    corner-top-right-shape: scoop;
  }

  .line {
    background: var(--accent-soft);
  }
</style>
