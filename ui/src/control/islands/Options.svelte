<script lang="ts">
  import type { IslandSettings } from '$lib/contract/IslandSettings';
  import type { IslandDefinition, IslandOption } from '../../islands/contract';
  import { change } from '../change.svelte';
  import Choice from '../parts/Choice.svelte';
  import Switch from '../parts/Switch.svelte';

  /** Whatever an island says can be set. Nothing here knows a single island. */
  const { island, settings }: { island: IslandDefinition; settings: IslandSettings } = $props();

  type Kind<K> = IslandOption & { readonly kind: K };
  const choices = $derived((island.options ?? []).filter((option): option is Kind<'choice'> => option.kind === 'choice'));
  const switches = $derived((island.options ?? []).filter((option): option is Kind<'switch'> => option.kind === 'switch'));

  const set = (key: string, value: unknown) => void change({ type: 'setIslandOption', id: settings.id, key, value });

  // A saved value this version does not know is as good as none.
  const switched = ({ key, initial }: Kind<'switch'>): boolean => {
    const saved = settings.options[key];
    return typeof saved === 'boolean' ? saved : initial;
  };
  const chosen = ({ key, initial, choices }: Kind<'choice'>): string =>
    choices.find((choice) => choice.value === settings.options[key])?.value ?? initial;
</script>

<div class="options" role="group" aria-label="{island.name} options">
  {#each choices as option (option.key)}
    <p><b>{option.label}</b>{#if option.note}<span class="note">{option.note}</span>{/if}</p>
    <Choice label={option.label} value={chosen(option)} options={option.choices} onchange={(value) => set(option.key, value)} />
  {/each}
  {#if switches.length > 0}
    <div class="switches">
      {#each switches as option (option.key)}
        <Switch label={option.label} note={option.note} on={switched(option)} onchange={(on) => set(option.key, on)} />
      {/each}
    </div>
  {/if}
</div>

<style>
  /* Everything lines up with the shelf above it: the island there shows at once what a change does. */
  .options {
    display: grid;
    align-items: center;
    padding: 8px 0 18px;
    gap: 8px 0;
    grid-template-columns: var(--side) minmax(0, 1fr);
  }

  p {
    display: grid;
    padding: 5px 14px 0 70px;
  }

  b {
    font: 500 15px/20px var(--font-ui);
  }

  .switches {
    display: grid;
    gap: 6px;
    grid-column: 2;
    grid-template-columns: 1fr 1fr;
  }

  @media (width >= 1240px) {
    /* Each as wide as in a pair under the choice above. */
    .switches {
      max-width: calc(1.5 * var(--control));
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    }
  }

  @media (max-width: 800px) {
    .switches {
      grid-template-columns: 1fr;
    }
  }
</style>
