<script lang="ts">
  import type { Dock } from '$design/dock.svelte';
  import { islands, update } from '../islands';
  import type { Host } from '../islands/contract';
  import Scope from './Scope.svelte';

  /** The islands of a dock, in the shape of its theme: the real one, a preview, or a sketch. */
  interface Props {
    dock: Dock;
    ids: readonly string[];
    dataOf: (id: string) => unknown;
    hostOf: (id: string) => Host;
  }

  const { dock, ids, dataOf, hostOf }: Props = $props();
  const definitionOf = (id: string) => (id === update.id ? update : islands.get(id));

  $effect.pre(() => {
    dock.nameOf = (id) => definitionOf(id)?.name ?? '';
  });
</script>

<Scope {dock}>
  {#each ids as id (id)}
    {const Island = $derived(definitionOf(id)!.component)}
    <Island {dock} data={dataOf(id)} host={hostOf(id)} />
  {/each}
</Scope>
