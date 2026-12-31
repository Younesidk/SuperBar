<script lang="ts">
  import type { AppMarkProps } from '../contract';
  import { BELL, CALM, CELL, CREST, crestOf, FOAM, FRONT, layersOf, roomOf, ROW, topOf } from './sea';
  import { seaOf } from './pointer.svelte';
  import Water from './Water.svelte';

  /** The start button brings the water for all apps. What an app adds is the room of its wave, which belongs to it. */
  const { dock, kind, seat, name, index, starting, chosen }: AppMarkProps = $props();

  /**
   * The keyboard is here: the wave of the app itself says so, with a thick line in the colour of the words. Where the
   * water is calm a small one comes up. The start button lights up its hill instead, and an island its own line.
   */
  const LINED = 5;
  const count = $derived((dock.apps?.apps.length ?? 0) + (dock.apps?.more ? 1 : 0));
  const crest = $derived.by(() => {
    const most = roomOf(index, count, null);
    if (seat.pose === 'focused') return { rise: FRONT.rise, half: Math.min(FRONT.half, most ?? FRONT.half) };
    return seat.pose === 'closed' ? { rise: 11, half: CELL / 2 } : crestOf(seat, layersOf(seat), most);
  });
  const stand = (foam: number) => `scale(${(crest.half / BELL.half).toFixed(4)}, ${((crest.rise + foam) / BELL.rise).toFixed(4)})`;

  $effect(() => {
    if (!starting) return;
    const { starting: all } = seaOf(dock);
    all.add(name);
    return () => all.delete(name);
  });
  const over = $derived(topOf(seat) - ROW);
</script>

{#if kind === 'start'}
  {#if dock.apps}<Water {dock} apps={dock.apps} />{/if}
{:else}
  <span class="tide-focus" style:left="{CELL / 2}px" style:bottom="{CALM - BELL.deep}px" aria-hidden="true">
    <i class="lined" style:clip-path={FOAM} style:transform={stand(LINED)}></i>
    <i style:clip-path={CREST} style:transform={stand(0)}></i>
  </span>
  <span class="tide-reach" data-starting={starting || undefined} data-shows={chosen ? layersOf(seat) : undefined} style:height="{Math.max(0, over)}px" aria-hidden="true"></span>
{/if}

<style>
  .tide-focus {
    position: absolute;
    visibility: hidden;
    pointer-events: none;
  }

  :global(:focus-visible) > .tide-focus {
    visibility: visible;
  }

  .tide-focus i {
    position: absolute;
    bottom: 0;
    left: -40px;
    width: 80px;
    height: 50px;
    background: var(--surface);
    transform-origin: 50% calc(100% - 10px);
  }

  .tide-focus .lined {
    background: var(--focus);
  }

  .tide-reach {
    position: absolute;
    right: 6px;
    bottom: 100%;
    left: 6px;
  }
</style>
