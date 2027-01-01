<script lang="ts">
  import { app } from '$lib/state.svelte';
  import { mergeOrder } from '../../dock/order';
  import { islands } from '../../islands';
  import { change } from '../change.svelte';
  import DockPicture from '../parts/DockPicture.svelte';
  import { MyDock } from '../parts/mydock.svelte';
  import { inList, settle, Sorter } from '../parts/sort.svelte';
  import IslandCard from './IslandCard.svelte';

  // Settings may name islands this version does not have. They stay in the file and out of sight.
  const known = $derived(
    app.settings!.islands.flatMap((settings) => {
      const island = islands.get(settings.id);
      return island ? [{ settings, island }] : [];
    }),
  );

  const sorter = new Sorter(inList, (order) => {
    const all = app.settings!.islands.map((island) => island.id);
    return change({ type: 'setIslandOrder', order: mergeOrder(all, order) });
  });

  let open = $state<string | null>(null);
  // With `open` in it the list is a new one when options unfold, and the cards below slide instead of jumping.
  const cards = $derived(sorter.sorted(known, (card) => card.settings.id).map((card) => ({ ...card, open: card.settings.id === open })));

  /** In a large window the whole dock stands above the list, and every island of the list right under its place on it. */
  const mine = new MyDock(() => cards.flatMap(({ settings }) => (settings.enabled ? [settings.id] : [])), { close: true });
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && sorter.cancel()} />

<div class="top">
  <div>
    <h2>Your dock</h2>
    <p class="note">Top to bottom here is left to right on the dock. Drag an island to move it.</p>
  </div>
  <div class="whole"><DockPicture {mine} /></div>
</div>

<ul {@attach sorter.home} onpointermove={sorter.move} onpointerup={sorter.up} onpointercancel={sorter.cancel}>
  {#each cards as { settings, island, open: unfolded }, i (settings.id)}
    {const held = $derived(sorter.held?.id === settings.id ? sorter.held : null)}
    <li data-sort={settings.id} data-held={held !== null} animate:settle>
      <div class={['lift', { held }]} style:transform={held ? `translate(0, ${held.y}px)` : undefined}>
        <IslandCard
          {island}
          {settings}
          {mine}
          open={unfolded}
          first={i === 0}
          last={i === cards.length - 1}
          ontoggle={() => (open = unfolded ? null : settings.id)}
          onmove={(by) => void sorter.step(settings.id, by, island.name)}
          ongrab={(event) => sorter.down(event, settings.id)}
        />
      </div>
    </li>
  {/each}
</ul>
<p class="unseen" aria-live="polite">{sorter.news}</p>

<style>
  .note {
    padding-bottom: 14px;
  }

  h2 {
    display: none;
    font: var(--type-title);
  }

  ul {
    position: relative;
    display: grid;
    gap: 10px;
  }

  /* A card that slides down uncovers the options of the one above it. */
  li,
  .lift {
    border-radius: 3px;
    background: var(--surface);
  }

  .lift {
    position: relative;
    transition: transform var(--spring-slide), z-index 0s 250ms;
  }

  .lift.held {
    z-index: 2;
    /* Some paper around what lies on it, only while it is in the hand. */
    box-shadow: 0 0 0 10px var(--surface), 0 14px 30px 6px var(--shadow);
    transition: none;
  }

  li:has(.held) {
    position: relative;
    z-index: 2;
    background: none;
  }

  li:has(.held) :global(*) {
    cursor: grabbing;
  }

  /* The dock in one piece, and below it taken apart. */
  @media (width >= 1240px) {
    .top {
      position: sticky;
      top: 0;
      z-index: 3;
      display: grid;
      padding-bottom: 10px;
      background: var(--surface);
      grid-template-columns: var(--side) minmax(0, 1fr);
    }

    h2 {
      display: block;
    }

    .top > div:first-child {
      align-self: end;
      padding-bottom: 8px;
    }

    .note {
      padding: 2px var(--gutter) 0 0;
    }

    .whole {
      --picture: clamp(112px, calc(var(--room) - 740px), 480px);
    }
  }
</style>
