<script lang="ts">
  import { tick } from 'svelte';
  import Icon from '$design/Icon.svelte';
  import { reducedMotion } from '$design/motion';
  import type { IslandSettings } from '$lib/contract/IslandSettings';
  import { app } from '$lib/state.svelte';
  import type { IslandDefinition } from '../../islands/contract';
  import { change } from '../change.svelte';
  import type { MyDock } from '../parts/mydock.svelte';
  import Switch from '../parts/Switch.svelte';
  import Options from './Options.svelte';
  import Specimen from './Specimen.svelte';

  interface Props {
    island: IslandDefinition;
    settings: IslandSettings;
    /** The whole dock this one is a part of. */
    mine: MyDock;
    open: boolean;
    first: boolean;
    last: boolean;
    ontoggle: () => void;
    onmove: (by: -1 | 1) => void;
    ongrab: (event: PointerEvent) => void;
  }

  const { island, settings, mine, open, first, last, ontoggle, onmove, ongrab }: Props = $props();
  const on = $derived(settings.enabled);
  const data = $derived(app.islands[island.id]);
  const there = $derived(on && data != null && island.visible(data));

  let card: HTMLElement;

  async function toggle() {
    ontoggle();
    await tick();
    card.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  function key(event: KeyboardEvent) {
    const by = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key] as -1 | 1 | undefined;
    if (!by || !event.ctrlKey) return;
    event.preventDefault();
    onmove(by);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -- the pointer's way to do what the two buttons do -->
<div class="card" bind:this={card} onkeydown={key}>
  <div class={['head', { bare: !there }]} onpointerdown={ongrab}>
    <div class="side">
      <Switch
        icon={island.icon}
        label={island.name}
        note={island.about}
        {on}
        onchange={(enabled) => void change({ type: 'setIslandEnabled', id: settings.id, enabled })}
      />
      {#if island.options?.length}
        <button class="more" aria-expanded={open} aria-label="{island.name} options" onclick={() => void toggle()}>
          <span class={{ turned: open }}><Icon name="chevron-down" size={20} /></span>
        </button>
      {/if}
    </div>
    <div class="ground">
      {#if there}<Specimen {island} {data} {mine} />{:else if on}<p>Nothing to show right now</p>{/if}
      <div class="moves">
        <button aria-label="Move {island.name} up" aria-disabled={first} onclick={() => onmove(-1)}><Icon name="chevron-up" size={20} /></button>
        <button aria-label="Move {island.name} down" aria-disabled={last} onclick={() => onmove(1)}><Icon name="chevron-down" size={20} /></button>
      </div>
    </div>
  </div>
  {#if open}<Options {island} {settings} />{/if}
</div>

<style>
  .card {
    --side: 320px;
  }

  .head {
    display: grid;
    height: 100px;
    grid-template-columns: var(--side) minmax(0, 1fr);
  }

  /* No island, no shelf: just what it is called. */
  .bare {
    height: 76px;
  }

  .bare .ground {
    background: none;
    box-shadow: none;
  }

  .bare .more {
    margin-block: 10px;
  }

  .ground p {
    padding: 28px 20px;
    color: var(--ink-soft);
    font: 400 14px/20px var(--font-ui);
  }

  .side {
    display: flex;
    padding-right: 8px;
    min-width: 0;
  }

  .more {
    display: grid;
    flex: none;
    width: 36px;
    margin: 18px 0 18px 4px;
    border-radius: 3px;
    place-items: center;
  }

  .more:hover {
    background: var(--seat);
  }

  .more span {
    transition: transform var(--spring-nudge);
  }

  .more .turned {
    transform: scaleY(-1);
  }

  /* A shelf the island stands on. */
  .ground {
    position: relative;
    overflow: hidden;
    border-radius: 3px;
    background: var(--hill-far);
    box-shadow: inset 0 -26px 0 var(--hill-mid);
    cursor: grab;
    touch-action: none;
  }

  .moves {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    display: grid;
    padding: 0 4px;
    background: var(--surface);
    opacity: 0;
    align-content: center;
    transition: opacity var(--fade);
  }

  .card:hover .moves,
  .card:has(:focus-visible) .moves {
    opacity: 1;
  }

  .moves button {
    display: grid;
    width: 40px;
    height: 40px;
    border-radius: 3px;
    place-items: center;
  }

  .moves button:hover {
    background: var(--seat);
  }

  .moves button[aria-disabled='true'] {
    background: none;
    opacity: 0.3;
  }

  @media (width >= 1240px) {
    .card {
      --side: inherit;
    }

    .head:not(.bare) {
      height: clamp(84px, 10vh, 100px);
    }

    .side {
      padding-right: 18px;
    }

    /* Its place in the row below the dock stays, with nothing on it. */
    .bare .ground {
      box-shadow: inset 0 0 0 1px var(--line);
    }
  }

  @media (max-width: 800px) {
    .card {
      --side: 252px;
    }
  }
</style>
