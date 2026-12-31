<script lang="ts">
  import { optionsOf } from '../../themes';
  import type { ThemeEntry, ThemeOption } from '../../themes/contract';
  import { look } from '../look.svelte';
  import Choice from '../parts/Choice.svelte';
  import Group from '../parts/Group.svelte';
  import Switch from '../parts/Switch.svelte';

  /** What can be set about one theme and no other. */
  const { entry }: { entry: ThemeEntry } = $props();

  type Kind<K> = ThemeOption & { readonly kind: K };
  const choices = $derived((entry.options ?? []).filter((option): option is Kind<'choice'> => option.kind === 'choice'));
  const switches = $derived((entry.options ?? []).filter((option): option is Kind<'switch'> => option.kind === 'switch'));

  const all = $derived(look.appearance.themeOptions);
  const now = $derived(optionsOf(entry, all[entry.id]));
  /** Every theme keeps its own, for when it is worn again. */
  const set = (key: string, value: unknown) => look.set({ themeOptions: { ...all, [entry.id]: { ...all[entry.id], [key]: value } } });
</script>

{#if choices.length + switches.length > 0}
  <div class="options">
    <Group name={entry.name} note="Only this theme has these.">
      {#each choices as option (option.key)}
        <div>
          <p><b>{option.label}</b>{#if option.note}<span class="note">{option.note}</span>{/if}</p>
          <Choice label={option.label} value={now[option.key] as string} options={option.choices} onchange={(value) => set(option.key, value)} />
        </div>
      {/each}
      {#if switches.length > 0}
        <div class="switches" style:--count={switches.length}>
          {#each switches as option (option.key)}
            <Switch label={option.label} note={option.note} on={now[option.key] === true} onchange={(on) => set(option.key, on)} />
          {/each}
        </div>
      {/if}
    </Group>
  </div>
{/if}

<style>
  .options {
    margin-top: 20px;
  }

  p {
    display: flex;
    align-items: baseline;
    padding: 12px 0 8px;
    gap: 10px;
  }

  b {
    font: 500 15px/20px var(--font-ui);
  }

  .switches {
    display: grid;
    gap: 6px;
    grid-template-columns: repeat(var(--count), minmax(0, 1fr));
  }
</style>
