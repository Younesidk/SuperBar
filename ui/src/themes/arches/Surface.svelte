<script lang="ts">
  import type { SurfaceApi, SurfaceProps } from '../contract';
  import Building from './Building.svelte';
  import Storey from './Storey.svelte';

  /** An island is a stretch of the aqueduct. A card about one app is a second storey on top of it. */
  const props: SurfaceProps = $props();

  let shape = $state<SurfaceApi>();
  export const set: SurfaceApi['set'] = (size) => shape?.set(size);
  export const morph: SurfaceApi['morph'] = (to, pace, now) => shape?.morph(to, pace, now) ?? [];
  export const target: SurfaceApi['target'] = () => shape?.target() ?? { w: 0, h: 0 };
</script>

{#if props.perched}<Storey bind:this={shape} {...props} />{:else}<Building bind:this={shape} {...props} />{/if}
