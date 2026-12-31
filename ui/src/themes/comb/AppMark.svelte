<script lang="ts">
  import type { AppMarkProps } from '../contract';
  import { BETWEEN, CARRY, CELL, drawn, liftOf, ringOf, RIM, rowOf, sidesOf, START, TURNED } from './cells';

  /**
   * One place in the comb and the tile that lies in it. A closed app leaves its place empty. A running one fills it. The
   * one in front is coloured and lit all around. Every window lights one side, like the pips of a die. An app that asks
   * has turned and does not fit any more.
   */
  const { dock, kind, seat, index, starting, chosen, dragging }: AppMarkProps = $props();

  const up = $derived(rowOf(index, dock.order.findIndex((place) => place.id === 'apps')));
  const pose = $derived(kind === 'app' ? (starting ? 'starting' : seat.pose) : seat.pose === 'attention' ? 'calls' : 'running');
  const sides = $derived(sidesOf(seat.segments.length, up));
  /** While the tile is in the hand, its place stays where it is going to be let go. */
  const drag = $derived(dragging ? dock.apps?.drag : null);
  const home = $derived(drag ? `translate(${drag.index * CELL - drag.x}px, ${CARRY - liftOf(up)}px)` : null);

  const RING = ringOf(RIM);

  /** The pictures of its windows leave room for an app in the upper row, and only the app knows where. See comb.css. */
  let cell: HTMLElement;
  const AT = '--comb-at';
  $effect(() => {
    if (!up || !chosen || dock.openId === 'apps') return;
    const style = cell.closest('[data-part=row]')?.querySelector<HTMLElement>('[data-part=names]')?.style;
    const middle = `${START + (index + 0.5) * CELL}px`;
    style?.setProperty(AT, middle);
    return () => style?.getPropertyValue(AT) === middle && style.removeProperty(AT);
  });
</script>

<span class={['comb-cell', kind, pose, up ? 'up' : 'down', { chosen, dragging }]} aria-hidden="true" bind:this={cell}>
  <span class="comb-place" style:transform={home}></span>
  <span class="comb-body" style:--turned={TURNED.toFixed(4)} style:--between={BETWEEN.toFixed(4)}>
    <svg viewBox="-32 -32 64 64">
      {#each sides as side, i (i)}<polygon class={{ front: seat.segments[i]?.active }} points={drawn(side)} />{/each}
      {#if sides.length === 0}<path class="comb-ring" d={RING} />{/if}
    </svg>
  </span>
  {#if chosen}<svg class="comb-mark" viewBox="-32 -32 64 64"><path d={RING} /></svg>{/if}
  <!-- A name and the pictures of windows reach down to an app in the lower row, between its neighbours. -->
  {#if !up}<span class="comb-tooth"></span>{/if}
</span>

<style>
  .comb-cell,
  .comb-place,
  .comb-place::before,
  .comb-body {
    position: absolute;
    inset: 0;
    border-radius: var(--point);
    corner-shape: bevel;
    pointer-events: none;
  }

  svg {
    position: absolute;
    bottom: -6px;
    left: -2px;
    width: 64px;
    height: 64px;
    overflow: visible;
    fill-rule: evenodd;
  }

  /* ---- the place ---- */
  .comb-place {
    transition: scale var(--spring-nudge);
    background: var(--comb-frame, var(--surface));
  }

  .comb-place::before {
    inset: 3px 3.46px;
    background: var(--comb-seat, var(--seat));
    content: '';
  }

  /* The tile has turned out of it. What is left of the place is one colour, or it would look like splinters. */
  .attention > .comb-place::before,
  .calls > .comb-place::before {
    content: none;
  }

  /* ---- the tile ---- */
  .comb-body {
    background: var(--comb-tile, var(--surface));
    transition:
      background-color 100ms linear,
      transform var(--spring-nudge),
      scale var(--spring-nudge),
      opacity 100ms linear;
  }

  polygon {
    fill: var(--accent);
  }

  .comb-ring {
    fill: var(--accent);
    opacity: 0;
    transition: opacity 100ms linear;
  }

  .closed .comb-body {
    opacity: 0;
    transform: scale(0.7);
  }

  /* It was called and is on its way: still smaller than its place. */
  .starting .comb-body {
    transform: scale(0.76);
  }

  .focused {
    --comb-tile: var(--seat-active);
  }

  .focused .comb-ring {
    opacity: 1;
  }

  .focused polygon {
    fill: var(--surface);
  }

  .focused polygon.front {
    fill: var(--accent);
  }

  .attention {
    --comb-tile: var(--seat-warm);
  }

  .attention .comb-body,
  .calls .comb-body {
    transform: rotate(30deg) scale(var(--turned));
  }

  /* Between the lit sides as well its corners touch, and nothing cuts them off. */
  .attention.chosen .comb-body,
  .calls.chosen .comb-body {
    transform: rotate(30deg) scale(var(--between));
  }

  .attention polygon {
    fill: var(--surface);
  }

  .calls .comb-ring {
    fill: var(--seat-warm);
    opacity: 1;
  }

  /* ---- whose card this is ---- */
  .comb-mark {
    fill: var(--ink);
  }

  .comb-tooth {
    position: absolute;
    bottom: calc(100% + 4px);
    left: -1.2px;
    width: 62.4px;
    height: 28px;
    background: var(--surface);
    clip-path: polygon(0 0, 100% 0, 74.1% 100%, 25.9% 100%);
    opacity: 0;
    transform: translateY(-8px);
    transition:
      opacity 80ms linear,
      transform var(--spring-nudge);
  }
</style>
