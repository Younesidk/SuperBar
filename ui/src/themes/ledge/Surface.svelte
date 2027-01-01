<script lang="ts">
  import Slab from '$design/Slab.svelte';
  import type { Corners, SlabPart } from '$design/slab';
  import type { SurfaceApi, SurfaceProps } from '../contract';
  import { CREST, R } from './metrics';

  const { id, message, open }: SurfaceProps = $props();

  const corners: Corners = [
    { rx: R, ry: R },
    { rx: R, ry: R },
    { rx: 0, ry: 0 },
    { rx: 0, ry: 0 },
  ];
  const behind: readonly SlabPart[] = [
    { name: 'crest', box: (s) => ({ l: R + 2, b: s.h, w: Math.max(0, s.w - (R + 2) * 2), h: CREST }) },
  ];

  let slab: Slab;
  export const set: SurfaceApi['set'] = (size) => slab.set(size);
  export const morph: SurfaceApi['morph'] = (to, pace, now) => slab.morph(to, pace, now);
  export const target: SurfaceApi['target'] = () => slab.target();

  const lit = $derived(message.tone === 'part' ? message.value : message.tone === 'full' || message.tone === 'warn' ? 1 : 0);
</script>

<div class={['ledge-surface', `tone-${message.tone}`, { open, apps: id === 'apps' }]} style:--lit={lit}>
  <Slab bind:this={slab} {corners} behind={id === 'apps' ? [] : behind} />
</div>

<style>
  .ledge-surface {
    --slab-shadow: 0 -1px 2px var(--shadow-near), 0 -4px 12px -4px var(--shadow);
  }

  .ledge-surface :global(.slab-crest) {
    overflow: clip;
    border-radius: 3px 3px 0 0;
    background: var(--accent-soft);
    opacity: 0;
    transition: opacity 140ms linear;
  }

  .ledge-surface:is(.tone-part, .tone-full, .tone-warn) :global(.slab-crest) {
    opacity: 1;
  }

  .ledge-surface.tone-warn :global(.slab-crest) {
    background: var(--low);
  }

  .ledge-surface.tone-full :global(.slab-crest) {
    background: var(--accent);
  }

  .ledge-surface.tone-part :global(.slab-crest::before) {
    position: absolute;
    inset: 0;
    background: var(--accent);
    content: '';
    transform: translateX(calc((var(--lit) - 1) * 100%));
  }
</style>
