<script lang="ts">
  import { untrack } from 'svelte';
  import { reducedMotion } from '$design/motion';
  import type { AppMarkProps } from '../contract';
  import { CELL, CREST, DUCKED, lean, LOW, PEAK, ROW, SEAM, sides, SLOPE, START, SUNK, TIP, type Pt } from './stone';

  /** One stone of the row. Its height and its peaks say what the app is doing. */
  const { dock, kind, seat, index, starting, chosen, dragging }: AppMarkProps = $props();

  const w = untrack(() => kind) === 'start' ? START : CELL;
  const foot = sides(w, 0);
  const top = sides(w, ROW);
  const wide = top.r - top.l;
  const MOST = 4;

  const at = (...points: Pt[]) => points.map(([x, y]) => `${x.toFixed(2)},${(ROW - y).toFixed(2)}`).join(' ');
  /** From the left end of the ridge. */
  const on = (...points: Pt[]) => points.map(([x, y]) => `${x.toFixed(2)},${(-y).toFixed(2)}`).join(' ');
  /** From an ordinary peak to one that is drawn out along the seam on its right. */
  const drawn = Math.atan((wide * (1 - CREST) + SLOPE * PEAK) / PEAK);
  /** Lower, but between the same two seams. */
  const sunk = `skewX(${Math.atan((SLOPE * SUNK) / (ROW - SUNK))}rad) scaleY(${(ROW - SUNK) / ROW})`;

  const carded = $derived(dock.openId === 'apps');
  /** Room for what stands above: the card of an app, or the pictures of windows right over this stone. */
  const ducked = $derived.by(() => {
    const { reach } = dock;
    if (carded || !reach || kind === 'start' || reach.h - reach.from < 60) return carded;
    const l = START + index * CELL;
    return l + CELL > reach.x && l < reach.x + reach.w;
  });
  /** The card has taken the ridge along. It brings it back at the end of its way, unless it goes on to another app. */
  let away = $state(false);
  const gone = $derived(carded && chosen);
  $effect(() => {
    if (gone || carded) return void (away = gone);
    if (!untrack(() => away)) return;
    const timer = setTimeout(() => (away = false), reducedMotion() ? 0 : 215);
    return () => clearTimeout(timer);
  });

  const up = $derived(kind === 'start' || starting || chosen || dragging || seat.pose !== 'closed');
  const count = $derived(seat.pose === 'attention' ? 1 : Math.max(1, seat.segments.length));
  const peak = (i: number) => {
    const active = seat.pose === 'attention' || (seat.pose === 'focused' && (seat.segments[i]?.active ?? true));
    const flat = i >= count || seat.pose === 'closed' || chosen;
    const tall = flat ? 0 : ((active ? PEAK : LOW) / PEAK) * (ducked ? DUCKED * (active ? 1 : 1.3) : 1);
    const skew = seat.pose === 'attention' ? -drawn : 0;
    return `translateX(${Math.min(1, i / count) * wide}px) scale(${i < count ? 1 / count : 0}, ${tall}) skewX(${skew}rad)`;
  };

  // ---- the points of the dock, where it begins and ends with an app ----
  const place = $derived(dock.standing('apps'));
  const first = $derived(kind === 'start' && (place === 'first' || place === 'only'));
  const last = $derived.by(() => {
    const { apps } = dock;
    if ((place !== 'last' && place !== 'only') || !apps || kind === 'start') return false;
    return kind === 'more' || (apps.more === null && index === apps.apps.length - 1);
  });
  const [t, u]: [Pt, Pt] = [[lean(26) - TIP, 26], [w - SEAM / 2 + lean(30) + TIP, 30]];
</script>

<div
  class={['facet-app', kind, seat.pose, { up, away: gone || away, spread: chosen && !carded, starting, dragging }]}
  style:--sunk={sunk}
  style:--ridge-x="{top.l}px"
  aria-hidden="true"
>
  <div class="body block-of-stone" style:clip-path="polygon({[[foot.l, 0], [top.l, ROW], [top.r, ROW], [foot.r, 0]].map(([x, y]) => `${x! + 8}px ${ROW - y!}px`).join(', ')})"></div>
  <svg width={w} height={ROW} viewBox="0 0 {w} {ROW}">
    <g class="ridge" style:transform-origin="0 0">
      {#each { length: MOST }, i (i)}
        <g style:transform={peak(i)}>
          <polygon class={['turned', { active: seat.segments[i]?.active ?? seat.pose === 'focused' }]} points={on([wide * 0.5, -1], [wide * CREST, PEAK], [wide, 0], [wide, -1])} />
          <polygon class={['lit', { active: seat.segments[i]?.active ?? seat.pose === 'focused' }]} points={on([0, -1], [0, 0], [wide * CREST, PEAK], [wide * CREST, -1])} />
        </g>
      {/each}
      <polygon class="block" points={on([0, -1], [0, 0], [SLOPE * 7, 7], [wide + SLOPE * 7, 7], [wide, 0], [wide, -1])} />
    </g>
    {#if kind === 'start'}
      <g class={['tip', { first }]} style:transform-origin="{lean(28)}px 28px">
        <polygon class="under" points={at(t, [t[0] + TIP + 9, 27], [foot.l + 1, 0], [foot.l, 0])} />
        <polygon class="over" points={at(t, [top.l, ROW], [top.l + 1, ROW], [t[0] + TIP + 9, 26])} />
      </g>
    {/if}
    <g class="block-of-stone" style:transform-origin="0 {ROW}px">
      <polygon class={['edge', { hidden: first }]} points={at([foot.l, 0], [top.l, ROW], [top.l + 6, ROW])} />
      <polygon class={['side', { hidden: last }]} points={at([foot.r, 0], [top.r, ROW], [foot.r - 9, 8])} />
      <polygon class="under" points={at([foot.l, 0], [foot.r, 0], [foot.r - 9, 8])} />
    </g>
    {#if kind === 'start'}
      <g class={['tip', { first }]} style:transform-origin="{lean(28)}px 28px">
        <polygon class="under" points={at([foot.l, 0], t, [t[0] + TIP + 9, 26.5])} />
        <polygon class="over" points={at(t, [top.l, ROW], [t[0] + TIP + 9, 26])} />
      </g>
    {:else}
      <g class={['tip', { last }]} style:transform-origin="{w - SEAM / 2 + lean(28)}px 28px">
        <polygon class="turned-side" points={at([top.r, ROW], [u[0], u[1] - 0.5], [u[0] - TIP - 9, 29.5])} />
        <polygon class="under" points={at([foot.r, 0], u, [u[0] - TIP - 9, 30])} />
      </g>
    {/if}
    <polygon class="ring" points={at([foot.l + 4.5, 4], [top.l + 3, ROW - 4], [top.r - 4.5, ROW - 4], [foot.r - 3, 4])} />
  </svg>
</div>

<style>
  .facet-app {
    --body: var(--stone);
    --edge: var(--stone-lit);
    --turned: var(--stone-turned);
    --under: var(--stone-dark);
    --lit: var(--peak-lit);
    --lee: var(--peak-turned);
    position: absolute;
    inset: 0;
    transition: transform var(--spring-nudge);
  }

  svg {
    position: absolute;
    inset: 0;
    overflow: visible;
  }

  /* A change of colour goes along with the peaks. */
  polygon {
    transition:
      fill 120ms linear,
      opacity 120ms linear;
  }

  /* Lies under the rest. Its shape leans out of its box on both sides. */
  .body {
    position: absolute;
    inset: 0 -8px;
    background: var(--body);
    transform-origin: 0 100%;
  }

  .edge,
  .over {
    fill: var(--edge);
  }

  .hidden {
    opacity: 0;
  }

  .side,
  .turned-side {
    fill: var(--turned);
  }

  .under {
    fill: var(--under);
  }

  /* ---- closed: it sinks between its neighbours, and has no ridge ---- */
  .block-of-stone,
  .ridge,
  .ridge g,
  .tip,
  .block {
    transition: transform var(--spring-slide);
  }

  .block-of-stone {
    transform: skewX(0rad) scaleY(1);

    &.body {
      transition:
        transform var(--spring-slide),
        background-color 120ms linear;
    }
  }

  .facet-app:not(.up) .block-of-stone {
    transform: var(--sunk);
  }

  .ridge {
    transform: translate(var(--ridge-x), 0) scaleY(1);
  }

  .facet-app:not(.up) .ridge {
    transform: translate(calc(var(--ridge-x) - 1.3px), 6px) scaleY(1);
  }

  .away .ridge {
    visibility: hidden;
  }

  .away .ridge g {
    transition: none;
  }

  /* ---- the peaks ---- */
  .lit {
    fill: var(--lit);
  }

  .turned {
    fill: var(--lee);
  }

  .lit.active {
    fill: var(--front-lit);
  }

  .turned.active {
    fill: var(--front-turned);
  }

  /* The sheet with the pictures of its windows stands on it. */
  .block {
    fill: var(--accent-soft);
    transform: scaleY(0);
  }

  .spread .block {
    transform: none;
  }

  .tip {
    transform: scaleX(0);
  }

  .tip.first,
  .tip.last {
    transform: none;
  }

  /* ---- closed, running, in front, asking ---- */
  .closed:where(:not(.start, .more)) {
    --body: var(--shut);
    --edge: var(--shut-lit);
    --turned: var(--shut-turned);
    --under: var(--shut-dark);
  }

  .running,
  .starting {
    --body: var(--live);
    --edge: var(--live-lit);
    --turned: var(--stone-turned);
    --under: var(--stone-dark);
  }

  /* In the hand it is nearer to the light. */
  .dragging {
    --body: var(--stone-held);
    --edge: var(--stone-held-lit);
    --turned: var(--stone);
    --under: var(--stone-turned);
  }

  .focused {
    --body: var(--front);
    --edge: color-mix(in oklab, var(--front), var(--to-light));
    --turned: color-mix(in oklab, var(--front), var(--to-side));
    --under: color-mix(in oklab, var(--front), var(--to-under));
  }

  .attention {
    --body: var(--seat-warm);
    --edge: color-mix(in oklab, var(--seat-warm), var(--to-light));
    --turned: color-mix(in oklab, var(--seat-warm), var(--to-side));
    --under: color-mix(in oklab, var(--seat-warm), var(--to-under));
    --lit: var(--warm-lit);
    --lee: var(--warm-turned);
  }

  /* The figure on it is not made for a warm ground. */
  .more.attention {
    --body: var(--stone);
    --edge: var(--stone-lit);
    --turned: var(--stone-turned);
    --under: var(--stone-dark);
  }

  .focused .ring {
    stroke: var(--front-focus);
  }

  .ring {
    fill: none;
    opacity: 0;
    stroke: var(--focus);
    stroke-width: 2px;
    transition: none;
  }
</style>
