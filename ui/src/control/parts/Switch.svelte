<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { IconName } from '$design/icons';

  /**
   * On or off, as on the dock: what is on has taken its seat. With a glyph the seat stands beside the words, without
   * one the whole tile is the seat. The word says it as well, so the colour is never alone.
   */
  interface Props {
    label: string;
    note?: string;
    icon?: IconName;
    on: boolean;
    onchange: (on: boolean) => void;
  }

  const { label, note, icon, on, onchange }: Props = $props();
  const id = $props.id();
</script>

<button
  class={[icon ? 'beside' : 'tile', { on }]}
  role="switch"
  aria-checked={on}
  aria-labelledby="{id}-name"
  aria-describedby={note ? `${id}-note` : undefined}
  onclick={() => onchange(!on)}
>
  {#if icon}<span class="seat"><Icon name={icon} size={22} /><span aria-hidden="true">{on ? 'On' : 'Off'}</span></span>{/if}
  <span class="what">
    <b id="{id}-name">{label}</b>
    {#if note}<small id="{id}-note">{note}</small>{/if}
  </span>
  {#if !icon}<span class="word" aria-hidden="true">{on ? 'On' : 'Off'}</span>{/if}
</button>

<style>
  button {
    display: flex;
    width: 100%;
    min-width: 0;
    border-radius: 3px;
    gap: 14px;
  }

  .beside {
    align-items: center;
  }

  .seat,
  .tile {
    background: var(--seat);
    transition: background-color 120ms linear;
  }

  .on .seat,
  .tile.on {
    background: var(--seat-active);
  }

  .seat {
    display: grid;
    flex: none;
    width: 56px;
    height: 64px;
    padding: 9px 0 7px;
    border-radius: 3px;
    box-shadow: inset 0 2px 0 var(--seat-shade);
    align-content: space-between;
    font: 500 13px/16px var(--font-ui);
    justify-items: center;
  }

  .on .seat {
    box-shadow: none;
  }

  .seat :global(svg),
  .word {
    transition: transform var(--spring-nudge);
  }

  button:hover .seat :global(svg),
  button:hover .word {
    transform: translateY(-2px);
  }

  button:active .seat :global(svg),
  button:active .word {
    transform: translateY(1px);
  }

  .tile {
    padding: 13px 14px;
  }

  .what {
    display: grid;
    flex: 1;
    align-content: start;
    min-width: 0;
    gap: 2px;
  }

  b {
    font: 500 15px/20px var(--font-ui);
  }

  small {
    color: var(--ink-soft);
    font: 400 13px/17px var(--font-ui);
  }

  .tile.on small {
    color: var(--ink);
  }

  .word {
    font: 500 13px/20px var(--font-ui);
  }
</style>
