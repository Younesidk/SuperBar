<script lang="ts">
  import type { SurfaceApi, SurfaceProps } from '../contract';
  import Annexe from './Annexe.svelte';
  import Building from './Building.svelte';

  /** The large buildings, and the card that is built into a house. The houses themselves are `AppMark`s. */
  const props: SurfaceProps = $props();

  let shape = $state<SurfaceApi>();
  let size = { w: 0, h: 0 };
  export const set: SurfaceApi['set'] = (to) => ((size = to), shape?.set(to));
  export const morph: SurfaceApi['morph'] = (to, pace, now) => ((size = to), shape?.morph(to, pace, now) ?? []);
  export const target: SurfaceApi['target'] = () => size;
</script>

{#if props.perched}
  <Annexe bind:this={shape} dock={props.dock} />
{:else if props.id !== 'apps'}
  <Building bind:this={shape} {...props} />
{/if}
