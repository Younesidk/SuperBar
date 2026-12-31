<script lang="ts">
  import { untrack } from 'svelte';
  import { Dock } from '$design/dock.svelte';
  import Scope from '../../dock/Scope.svelte';
  import type { IslandDefinition } from '../../islands/contract';
  import { worn } from '../../themes/worn.svelte';
  import { StillHost } from './StillHost';

  /** The island itself, the way it stands on the dock at this moment. */
  const { island, data }: { island: IslandDefinition; data: unknown } = $props();

  const dock = untrack(() => new Dock(worn.theme, { gap: 0, side: 0 }));
  $effect.pre(() => {
    dock.theme = worn.theme;
  });
  const host = untrack(() => new StillHost(island.id, dock));

  let room = $state(0);
  $effect.pre(() => {
    dock.viewport = room;
    dock.order = [{ id: island.id, zone: 'left' }];
  });

  const width = $derived(dock.restWidth(island.id));
  /** Only on a very narrow window: smaller is better than cut off. */
  const fit = $derived(width > room && room > 0 ? room / width : 1);
  const Island = $derived(island.component);
</script>

<div class="spot" bind:clientWidth={room} inert aria-hidden="true">
  {#if room > 0}
    <div class="scale" style:transform="scale({fit})"><Scope {dock}><Island {dock} {data} {host} /></Scope></div>
  {/if}
</div>

<style>
  .spot {
    position: absolute;
    right: 20px;
    bottom: 13px;
    left: 20px;
    height: 0;
  }

  .scale {
    position: absolute;
    bottom: 0;
    left: 0;
    transform-origin: 0 100%;
  }

  /* On a narrow screen the dock leaves these out. This window is always narrow, but nothing is short of room here. */
  .scale :global(.rest .words),
  .scale :global(.rest .date) {
    display: block;
  }
</style>
