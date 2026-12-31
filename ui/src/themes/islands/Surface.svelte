<script lang="ts">
  import Slab from '$design/Slab.svelte';
  import type { SurfaceApi, SurfaceProps } from '../contract';
  import { cardStock } from './stock';

  const { dock, id, message, open }: SurfaceProps = $props();

  let slab: Slab;
  export const set: SurfaceApi['set'] = (size) => slab.set(size);
  export const morph: SurfaceApi['morph'] = (to, pace, now) => slab.morph(to, pace, now);
  export const target: SurfaceApi['target'] = () => slab.target();

  const apps = $derived(id === 'apps' ? dock.apps : null);
  const front = $derived(apps?.front ?? -1);
  /** The edge of the apps says which one is in front. With a card on the row it is too far away for that. */
  const edge = $derived(!apps ? message.tone : front < 0 || open ? 'plain' : 'part');
  const lit = $derived(front < 0 ? 0 : dock.theme.geometry.apps.start + dock.theme.geometry.apps.cell * front + 3);
</script>

<div class={['stock', `edge-${edge}`, { apps }]} style:--lit={apps ? 1 : message.value} style:--front="{lit}px">
  <Slab bind:this={slab} corners={cardStock.corners} behind={cardStock.behind} />
</div>

<style>
  .stock {
    --sheet-colour: var(--accent-soft);
  }

  .edge-full {
    --sheet-colour: var(--accent);
  }

  .edge-warn {
    --sheet-colour: var(--low);
  }

  .stock :global(.slab-lit) {
    overflow: clip;
    border-top-left-radius: 4px;
    background: none;
  }

  .edge-part :global(.slab-lit::before) {
    position: absolute;
    inset: 0;
    background: var(--accent);
    content: '';
    transform: translateX(calc((var(--lit) - 1) * 100%));
  }

  /* A dim piece stands over every running app, a bright one over the app in front. */
  .stock.apps :global(.slab-lit::before) {
    inset: 0 auto 0 0;
    width: 44px;
    border-radius: 2px 2px 0 0;
    transform: translateX(var(--front));
    transition: transform var(--spring-slide);
  }
</style>
