<script lang="ts">
  import type { AppMarkProps } from '../contract';

  /**
   * Each running app sits in a recessed well with a segmented top rail.
   * The focused app or one asking for attention lifts a tactile keycap up to the 48 px taskbar ceiling.
   */
  const { kind, seat, starting, dragging }: AppMarkProps = $props();
  const raised = $derived(seat.pose === 'focused' || seat.pose === 'attention');
</script>

{#if kind === 'app' || (kind === 'more' && seat.pose === 'attention')}
  <span class={['ledge-mark', seat.pose, { starting, dragging, more: kind === 'more' }]} aria-hidden="true">
    <span class={['cap', { up: raised }]}></span>
    <span class="well">
      {#if seat.segments.length > 0}
        {#each seat.segments as segment, s (s)}<i class={{ active: segment.active }}></i>{/each}
      {:else}
        <i class={{ active: seat.pose === 'focused' }}></i>
      {/if}
    </span>
    {#if seat.pose === 'running'}
      <span class="rail">
        {#each seat.segments.length > 0 ? seat.segments : [{ active: false }] as _, s (s)}<i></i>{/each}
      </span>
    {/if}
  </span>
{/if}

<style>
  .ledge-mark {
    position: absolute;
    inset: 0 2px;
    pointer-events: none;
    transition: opacity 120ms linear;
  }

  /* Raised cap lifting 6 px above the 42 px plinth to kiss the exact native taskbar ceiling. */
  .cap {
    position: absolute;
    top: -6px;
    right: 0;
    left: 0;
    height: 6px;
    border-top: 3px solid var(--accent);
    border-radius: 6px 6px 0 0;
    background: var(--seat-active);
    box-shadow: inset 0 1px 0 var(--highlight);
    opacity: 0;
    transform: translateY(6px);
    transition:
      opacity 160ms linear,
      transform var(--spring-nudge);
  }

  .cap.up {
    opacity: 1;
    transform: none;
  }

  .attention .cap {
    border-top-color: var(--seat-warm);
    background: var(--seat-warm);
    transition:
      opacity 600ms ease-out,
      transform var(--spring-nudge);
  }

  .well {
    position: absolute;
    inset: 5px 0 3px;
    display: flex;
    overflow: hidden;
    border-radius: 5px;
    gap: 2px;
  }

  .focused .well,
  .attention .well {
    top: 0;
    bottom: 0;
    border-radius: 0;
  }

  .well i {
    flex: 1;
    background: var(--seat);
    box-shadow: inset 0 1px 0 var(--seat-shade);
  }

  .well i.active {
    background: var(--seat-active);
    box-shadow: none;
  }

  .attention .well i {
    background: var(--seat-warm);
    box-shadow: none;
    transition: background-color 600ms ease-out;
  }

  /* Running indicator along the top edge of the recessed well. */
  .rail {
    position: absolute;
    top: 0;
    right: 4px;
    left: 4px;
    display: flex;
    height: 3px;
    gap: 2px;
  }

  .rail i {
    flex: 1;
    border-radius: 0 0 2px 2px;
    background: var(--accent-mid);
  }

  .closed {
    opacity: 0;
  }

  .starting {
    opacity: 0.5;
  }

  .dragging {
    opacity: 0;
  }
</style>
