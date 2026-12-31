<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { MenuEntry } from '../../islands/contract';

  interface Props {
    entries: readonly MenuEntry[];
    close: () => void;
    label?: string;
    /** One below the other, in two columns, or side by side as buttons. */
    flow?: 'list' | 'columns' | 'row';
  }

  const { entries, close, label = 'Menu', flow = 'list' }: Props = $props();

  let list: HTMLElement;

  function key(event: KeyboardEvent) {
    const move = { ArrowDown: 1, ArrowUp: -1, ...(flow === 'row' ? { ArrowRight: 1, ArrowLeft: -1 } : {}) }[event.key];
    if (!move) return;
    event.preventDefault();
    const items = [...list.querySelectorAll<HTMLElement>('button')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + move + items.length) % items.length]?.focus();
  }
</script>

<div class={['menu', flow]} role="menu" tabindex="-1" aria-label={label} bind:this={list} onkeydown={key}>
  {#each entries as entry, i (entry === 'line' ? i : entry.label)}
    {#if entry === 'line'}
      <hr data-fade />
    {:else}
      <button
        role="menuitem"
        class={{ danger: entry.danger, main: entry.main }}
        data-fade
        onclick={() => {
          entry.act();
          if (!entry.stays) close();
        }}
      >
        <Icon name={entry.icon} size={20} />
        <span>{entry.label}</span>
      </button>
    {/if}
  {/each}
</div>

<style>
  .menu {
    display: grid;
    width: 248px;
    padding: 8px;
    outline: none;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    width: auto;
    gap: 4px;
  }

  .row button {
    padding-right: 14px;
  }

  .columns {
    width: 100%;
    min-width: 400px;
    column-gap: 4px;
    grid-template-columns: 1fr 1fr;
  }

  .columns hr {
    grid-column: 1 / -1;
  }

  hr {
    height: 1px;
    margin: 6px 8px;
    border: 0;
    background: var(--line);
  }

  button {
    display: flex;
    align-items: center;
    height: 36px;
    padding: 0 10px;
    gap: 12px;
    border-radius: var(--r-s);
    text-align: left;
  }

  button :global(svg) {
    color: var(--ink-soft);
  }

  button:hover,
  button:focus-visible {
    background: var(--seat);
  }

  .main {
    background: var(--accent);
    font-weight: 500;
  }

  .main,
  .main :global(svg) {
    color: var(--accent-ink);
  }

  .main:hover,
  .main:focus-visible {
    background: var(--ink);
    color: var(--surface);
  }

  .main:hover :global(svg),
  .main:focus-visible :global(svg) {
    color: var(--surface);
  }

  .danger,
  .danger :global(svg) {
    color: var(--danger);
  }
</style>
