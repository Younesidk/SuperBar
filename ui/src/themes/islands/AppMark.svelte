<script lang="ts">
  import type { AppMarkProps } from '../contract';

  /** The seat an app sits in: filled while it is in front, warm when it asks, one piece per window. */
  const { kind, seat, starting, dragging }: AppMarkProps = $props();
</script>

{#if kind === 'app'}
  <span class={['seat', seat.pose, { starting, dragging }]} aria-hidden="true">
    {#if seat.segments.length > 0}
      {#each seat.segments as segment, s (s)}<i class={{ active: segment.active }}></i>{/each}
    {:else}
      <i class={{ active: seat.pose === 'focused' }}></i>
    {/if}
  </span>
{/if}

<style>
  .seat {
    position: absolute;
    inset: 6px 3px;
    display: flex;
    overflow: hidden;
    border-radius: 2px;
    opacity: 1;
    transition: opacity 120ms linear;
  }

  .seat i {
    position: relative;
    flex: 1;
    background: var(--seat);
    box-shadow: inset 0 2px 0 var(--seat-shade);
  }

  .seat i::before,
  .seat i::after {
    position: absolute;
    inset: 0;
    background: var(--seat-active);
    content: '';
    opacity: 0;
    transition: opacity 120ms linear;
  }

  .seat .active::before {
    opacity: 1;
  }

  /* Where one window ends and the next begins. The slit stops above the icon and never runs behind it. */
  .seat i + i {
    mask:
      linear-gradient(#000 0 0) 3px 0 / 100% 100% no-repeat,
      linear-gradient(#000 0 0) 0 7px / 4px 100% no-repeat;
  }

  /* Warmth comes once and stays until someone looks. */
  .seat i::after {
    background: var(--seat-warm);
    transition: opacity 600ms ease-out;
  }

  .attention i::after {
    opacity: 1;
  }

  .closed {
    opacity: 0;
  }

  .starting {
    opacity: 0.5;
  }

  /* An app that leaves its place leaves the seat behind. */
  .dragging {
    opacity: 0;
  }
</style>
