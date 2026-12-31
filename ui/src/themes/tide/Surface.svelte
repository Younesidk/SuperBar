<script lang="ts">
  import type { SurfaceApi, SurfaceProps } from '../contract';
  import Hill from './Hill.svelte';

  /** Every widget is a swell. The apps have water of their own, in front of everything that comes up between them. */
  const { dock, id, message, perched = false }: SurfaceProps = $props();

  let swell = $state<Hill>();
  let size = { w: 0, h: 0 };
  const bare = $derived(id === 'apps' && !perched);

  export const set: SurfaceApi['set'] = (to) => ((size = to), swell?.set(to));
  export const morph: SurfaceApi['morph'] = (to, pace, now) => ((size = to), swell?.morph(to, pace, now) ?? []);
  export const target: SurfaceApi['target'] = () => size;
</script>

{#if dock.held?.id === id}<i data-held hidden></i>{/if}
{#if !bare}<Hill bind:this={swell} {dock} {id} {message} behind={perched} />{/if}
