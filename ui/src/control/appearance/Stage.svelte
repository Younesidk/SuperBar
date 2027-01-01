<script lang="ts">
  import { untrack } from 'svelte';
  import type { Dock } from '$design/dock.svelte';
  import type { DockSize } from '$lib/contract/DockSize';
  import { entryOf } from '../../themes';
  import { worn } from '../../themes/worn.svelte';
  import Desk from '../parts/Desk.svelte';
  import { cast } from './cast.svelte';
  import type { IdleQueue } from './idle';
  import Scene, { spanOf } from './Scene.svelte';

  /** The dock as it is going to be, in its real size: every state an app can have, and a widget or two. */
  const { size, queue }: { size: DockSize; queue: IdleQueue } = $props();

  /** The zoom Rust gives the dock's window. */
  const ZOOM: Record<DockSize, number> = { small: 0.9, medium: 1, large: 1.2 };
  const AIR = 14;
  /** Below this the largest dock with two widgets would not fit any more. */
  const ROOMY = 760;
  /** From here on the dock grows with the stage. */
  const TALL = 260;

  let room = $state(0);
  let height = $state(0);
  let there = $state(false);
  untrack(() => queue.add(() => (there = true)));
  const ids = $derived(room >= ROOMY && cast.music ? ['apps', 'music', 'system'] : ['apps', 'system']);

  function view(dock: Dock) {
    const { left, right } = spanOf(dock);
    // Where the largest does not fit, all three get smaller: what counts is the difference between them. A high stage has
    // room for a dock that is larger than life.
    const fit = Math.min(Math.max(1, height / TALL), room / ((right - left + 2 * AIR) * ZOOM.large));
    const zoom = entryOf(dock.theme.id).fixedSize ? ZOOM.medium : ZOOM[size];
    return { x: (left + right) / 2, scale: zoom * fit };
  }
</script>

<div class="stage" inert aria-hidden="true" bind:clientWidth={room} bind:clientHeight={height}>
  <Desk>
    {#if there && room > 0}<Scene theme={worn.theme} {ids} width={room} {view} turns />{/if}
  </Desk>
</div>

<style>
  .stage :global(.desk) {
    height: var(--stage, 150px);
    contain: strict;
  }

  .stage :global(.scene) {
    transition: transform var(--spring-slide);
  }
</style>
