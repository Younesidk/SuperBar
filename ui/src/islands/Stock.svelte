<script lang="ts">
  import type { Snippet } from 'svelte';
  import Island from '$design/Island.svelte';
  import type { Dock } from '$design/dock.svelte';
  import Menu from '$lib/ui/Menu.svelte';
  import type { Message } from '../themes/contract';
  import type { Host, MenuEntry } from './contract';
  import './stock.css';

  /** What every island has in common: its menu, and one message for its shape. What goes on it is up to the island. */
  interface Props {
    dock: Dock;
    host: Host<never>;
    id: string;
    /** What a screen reader says, with the current value in it. */
    label: string;
    /** The one thing the shape says for this island. How is up to the theme. */
    tone?: Message['tone'];
    /** For `part`: how much, from 0 to 1. */
    value?: number;
    /** The island's own entries, above the ones every island has. */
    entries?: readonly MenuEntry[];
    row: Snippet;
    card?: Snippet<[close: () => void]>;
    above?: Snippet<[close: () => void]>;
    onwheel?: (event: WheelEvent) => void;
  }

  const { dock, host, id, label, tone = 'plain', value = 0, entries = [], row, card, above, onwheel }: Props = $props();
</script>

{#snippet menu(close: () => void)}
  <Menu entries={[...entries, ...(entries.length > 0 ? (['line'] as const) : []), ...host.menu]} {close} />
{/snippet}

<div class="stock">
  <Island {dock} {id} {label} message={{ tone, value }} {row} {card} {above} menu={above ? undefined : menu} {onwheel} />
</div>
