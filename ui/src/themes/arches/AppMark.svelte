<script lang="ts">
  import { onMount } from 'svelte';
  import { REDUCED_FADE, reducedMotion } from '$design/motion';
  import type { AppMarkProps } from '../contract';
  import { above } from './above.svelte';
  import { rows, type Bay } from './bays';
  import { ARCH, archPath, ATTIC, atticOf, CELL, CROWN, DECK, EDGE, GATE, KEY, lowPath, PORTAL, raiseOf, RING, ringPaths, START, windowsOf } from './stone';

  /**
   * One bay: stone with an arch in it, and what the arch is filled with. Closed, there is a low wall, and above it the
   * arch is open. An app that runs is walled up. The one in front has a taller arch. Every window is a small arch in a
   * row on top. Somebody who asks puts a keystone in.
   */
  const { dock, kind, seat, name, index, starting, chosen, dragging }: AppMarkProps = $props();

  const w = $derived(kind === 'start' ? START : CELL);
  const arch = $derived(kind === 'start' ? GATE : ARCH);
  const x = $derived((w - arch) / 2);
  /** A card stands on this app: its arch goes up into it. */
  const portal = $derived(chosen && dock.openId === 'apps');
  const raise = $derived(portal ? PORTAL : raiseOf(seat));
  const attic = $derived(portal ? 0 : atticOf(seat));
  /** The small arches that were there last, so that they can go down behind the deck. */
  let last = $state.raw<AppMarkProps['seat']['segments']>([]);
  $effect.pre(() => {
    if (seat.segments.length > 0) last = seat.segments;
  });
  const small = $derived(windowsOf(last.length));
  /** The pictures of its windows stand on small arches of their own, as wide as they are and up to them from the deck. */
  const pictures = $derived(chosen && !portal ? dock.reach : null);
  const room = $derived(pictures ? pictures.from - EDGE : 0);
  const low = $derived(pictures && room > 4 ? lowPath(pictures.x, pictures.w, room) : null);
  $effect.pre(() => {
    const mine = pictures;
    if (!mine) return;
    above.pictures = mine;
    return () => {
      if (above.pictures === mine) above.pictures = null;
    };
  });
  /** They come up out of the deck, and go back there. */
  const build = (_: Element) => (reducedMotion() ? { duration: REDUCED_FADE, css: (t: number) => `opacity: ${t}` } : { duration: 90, css: (t: number) => `transform: scaleY(${t})` });
  /** Its place in the viaduct, while it is in the hand. */
  const home = $derived(dragging && dock.apps?.drag ? index * CELL - dock.apps.drag.x : 0);

  /** An arch that is lifted still stands on the ground. */
  const DEEP = PORTAL + 4;
  /** What is in an arch goes on a little behind the stones around it, so that nothing shines through in between. */
  const UNDER = 2;
  const HIGH = DEEP + CROWN + UNDER;
  const crown = $derived(archPath(x, arch, CROWN, -DEEP));

  // ---- its place in the row, for the wall that covers it when there is no room any more ----
  let root: HTMLElement;
  let bay: Bay | undefined;
  onMount(() => {
    if (kind === 'start') return;
    const row = rows.get(dock) ?? new Set();
    rows.set(dock, row);
    row.add((bay = { el: root.parentElement!, name, more: kind === 'more', at: index, from: index, was: index, whole: false, until: 0, gone: null }));
    return () => row.delete(bay!);
  });
  $effect.pre(() => {
    const at = index;
    if (bay) bay.at = at;
  });
  /** An app that has left the row stays in the page until the wall has covered it. This only says for how long. */
  const COVERED = 420;
  const leave = (_: Element) => ({ duration: dock.theme.id === 'arches' && !reducedMotion() ? COVERED : 0 });
  const { stones, key } = $derived(ringPaths(w / 2, attic > 0 ? DECK - 1 : DECK + KEY));
</script>

{#if low}
  <svg class="low-arches" viewBox="{START + index * CELL} -100 {w} 100" aria-hidden="true" transition:build><path class="stone" d={low} /></svg>
{/if}
<span class={['arches-bay', seat.pose, kind, { starting, portal, chosen, dragging }]} style:width="{w}px" style:transform="translate({home}px, {-raise}px)" bind:this={root} out:leave|global aria-hidden="true">
  <svg class="attic" viewBox="0 -100 {w} 100" style:transform="translateY({ATTIC - attic}px)">
    {#if last.length > 0}
      <path class="stone" fill-rule="evenodd" d="M{small.x - 5} {-DECK + 1}V{-DECK - ATTIC}H{small.x + small.all + 5}V{-DECK + 1}Z" />
      {#each last as segment, i (i)}
        <path class={['light', { active: segment.active }]} d="{archPath(small.x + i * (small.w + small.gap), small.w, DECK + ATTIC - 4, DECK - 1)}Z" />
      {/each}
      <path class="edge" d="M{small.x - 7} {-DECK - ATTIC}H{small.x + small.all + 7}V{-DECK - ATTIC + 2.5}H{small.x - 7}Z" />
    {/if}
  </svg>
  <span class="bore" style:left="{x - UNDER}px" style:width="{arch + 2 * UNDER}px" style:clip-path="path('{archPath(0, arch + 2 * UNDER, 0, -HIGH)}Z')">
    <span class="low"></span>
    <span class="fill"></span>
  </span>
  <svg viewBox="0 -100 {w} 100">
    <path class="stone" fill-rule="evenodd" d="M-0.5 {DEEP}V{EDGE - DECK}H0V{-DECK}H{w}V{EDGE - DECK}H{w + 0.5}V{DEEP}Z{crown}Z" />
    <path class="ring" d={archPath(x - RING / 2, arch + RING, CROWN + RING / 2, -DEEP)} />
    <path class="edge top" d="M-0.5 {-DECK}H{w + 0.5}V{EDGE - DECK}H-0.5Z" />
    <g class="key">
      <path d={stones} />
      <path d={key} />
      {#if attic > 0}<path d="M{w / 2 - 9} {-DECK - attic}L{w / 2 - 11} {-DECK - attic - KEY}H{w / 2 + 11}L{w / 2 + 9} {-DECK - attic}Z" />{/if}
    </g>
  </svg>
</span>
{#if dragging}<span class={['arches-hand', seat.pose]}></span>{/if}

<style>
  .arches-bay {
    position: absolute;
    bottom: 0;
    left: 0;
    height: 0;
    pointer-events: none;
    transition: transform var(--spring-slide);
  }

  .dragging {
    transition: none;
  }

  svg {
    position: absolute;
    bottom: 0;
    left: 0;
    width: 100%;
    height: 100px;
    overflow: visible;
    transition: transform var(--spring-slide);
  }

  .stone {
    fill: var(--surface);
  }

  .edge {
    fill: var(--accent-soft);
    transition: opacity 100ms linear;
  }

  .light {
    fill: var(--accent-mid);
  }

  .light.active {
    fill: var(--accent);
  }

  .low-arches {
    pointer-events: none;
    transform-origin: 0 25px;
    transition: none;
  }

  /* ---- what the arch is filled with ---- */
  .bore {
    position: absolute;
    bottom: -45px;
    height: 109px;
  }

  .low,
  .fill {
    position: absolute;
    inset: 0;
  }

  .low {
    top: auto;
    height: 92px;
    border-top: 2px solid var(--accent-soft);
    background: var(--surface);
  }

  .fill {
    background: var(--seat);
    transform: translateY(100%);
    transition:
      transform var(--spring-slide),
      background-color 120ms linear;
  }

  .running .fill,
  .focused .fill,
  .attention .fill,
  .portal .fill {
    transform: none;
  }

  /* Still being built: walled up as high as the wall was, and the ring has not met at the top. */
  .starting .fill {
    transform: translateY(19px);
  }

  .focused .fill {
    background: var(--seat-active);
  }

  .attention:not(.more) .fill {
    background: var(--seat-warm);
  }

  .ring {
    fill: none;
    opacity: 0;
    stroke: var(--accent-mid);
    stroke-width: 3;
    transition: opacity 120ms linear;
  }

  .running .ring,
  .focused .ring,
  .starting .ring {
    opacity: 1;
  }

  .focused .ring {
    stroke: var(--accent);
  }

  .starting .ring {
    clip-path: inset(15% 0 0);
  }

  .chosen .ring {
    opacity: 1;
    stroke: var(--ink);
  }

  :global(:focus-visible) > .arches-bay .ring {
    opacity: 1;
    stroke: var(--ink);
    stroke-width: 6;
  }

  .portal .top,
  :is(.portal, .dragging) .attic {
    opacity: 0;
  }

  .attic {
    transition:
      transform var(--spring-slide),
      opacity 60ms linear;
  }

  /* ---- the keystone ---- */
  .key {
    fill: var(--seat-warm);
    opacity: 0;
    transform: translateY(14px);
    transition:
      transform var(--spring-slide),
      opacity 120ms linear;
  }

  .attention:not(.portal) .key {
    opacity: 1;
    transform: none;
  }

  /* ---- in the hand: it rides along on the deck ---- */
  .arches-hand {
    position: absolute;
    bottom: 74px;
    left: 4px;
    width: 44px;
    height: 47px;
    border-radius: 22px 22px 0 0;
    background: var(--seat);
    box-shadow: inset 0 0 0 3px var(--accent-mid);
  }
</style>
