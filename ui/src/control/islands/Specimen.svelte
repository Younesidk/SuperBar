<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { Dock } from '$design/dock.svelte';
  import Scope from '../../dock/Scope.svelte';
  import type { IslandDefinition } from '../../islands/contract';
  import { worn } from '../../themes/worn.svelte';
  import type { MyDock } from '../parts/mydock.svelte';
  import { settles } from '../parts/settle';
  import { StillHost } from './StillHost';

  /**
   * The island itself, the way it stands on the dock at this moment. Below a picture of the whole dock it stands right
   * under its place there, and is as large as there.
   */
  const { island, data, mine }: { island: IslandDefinition; data: unknown; mine: MyDock } = $props();

  const dock = untrack(() => new Dock(worn.theme, { gap: 0, side: 0 }));
  $effect.pre(() => {
    dock.theme = worn.theme;
  });
  let stand = $state<HTMLElement>();
  onDestroy(settles(dock, () => stand));
  const host = untrack(() => new StillHost(island.id, dock));
  const spot = $derived(mine.spotOf(island.id));

  let room = $state(0);
  $effect.pre(() => {
    // As wide as there, so that the same apps fit.
    dock.viewport = spot?.width ?? room;
    dock.order = [{ id: island.id, zone: 'left' }];
  });

  const width = $derived(dock.restWidth(island.id));
  /** Only on a very narrow window: smaller is better than cut off. */
  const fit = $derived(width > room && room > 0 ? room / width : 1);
  const Island = $derived(island.component);
  let framed = 0;
  /** The window has another size: everything is at once where it belongs. */
  const follows = $derived.by(() => {
    const resized = mine.room !== framed;
    framed = spot ? mine.room : 0;
    return resized;
  });
  /** The scale and the place are two boxes: the place changes with the order, the scale with the window, and only the first takes its time. */
  const scale = $derived(spot ? `translateX(${(mine.room / 2 - mine.view.x * mine.view.scale).toFixed(2)}px) scale(${mine.view.scale.toFixed(4)})` : `scale(${fit})`);
</script>

<div class={['spot', { under: mine.room > 0, follows, lost: mine.room > 0 && !mine.ready }]} bind:clientWidth={room} inert aria-hidden="true">
  {#if room > 0}
    <div class="scale" style:transform={scale} bind:this={stand}>
      <div class="place" style:transform={spot ? `translateX(${spot.x}px)` : null}><Scope {dock}><Island {dock} {data} {host} /></Scope></div>
    </div>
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

  .under {
    right: 0;
    left: 0;
  }

  .scale {
    position: absolute;
    bottom: 0;
    left: 0;
    transform-origin: 0 100%;
  }

  .under .place {
    transition:
      transform var(--spring-slide),
      opacity var(--fade);
  }

  .under.follows .place {
    transition: opacity var(--fade);
  }

  /* The whole dock is not drawn yet, and nobody knows where this one belongs. */
  .lost .place {
    opacity: 0;
  }

  /* On a narrow screen the dock leaves these out. This window is always narrow, but nothing is short of room here. */
  .scale :global(.rest .words),
  .scale :global(.rest .date) {
    display: block;
  }
</style>
