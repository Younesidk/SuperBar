<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { clock, play } from '$design/motion';
  import { acrossOf, upOf } from '$design/spring';
  import type { SurfaceApi, SurfaceProps } from '../contract';
  import { cover } from './bays';
  import { besidesOf } from './deck';
  import { Moving, type Course, type Stones } from './moving';
  import { archPath, BAND, BAY, BOTTOM, CORNICE, CROWN, DECK, EDGE, END, FAR, FOOT, GAP, halfOf, LAP, OVER, PIER, reachOf, ROW, SIDE, SPAN, springPath } from './stone';

  /**
   * One stretch of the aqueduct: a wall on a long low arch, with a deck on top and half an arch on either side for its
   * neighbours. For a card the deck goes up on its piers, and between them and the card two high arches open. The deck
   * of the neighbours runs on through them. The coloured stones of the low arch say what the island has to say.
   *
   * The deck never ends between two islands: it goes on a good way behind the next one. See `arches.css` for whose it is.
   *
   * The apps are built bay by bay, and only need what is at the two ends.
   */
  const { dock, id, message, open, face }: SurfaceProps = $props();

  const bare = $derived(id === 'apps');
  const beside = $derived(besidesOf(dock, id));
  const width = $derived(dock.restWidth(id));
  const reach = $derived(reachOf(width || 200));
  const cap = $derived(FOOT + reach);
  const last = $derived({ left: beside.left === null, right: beside.right === null });
  const r = $derived(halfOf(beside.left ?? GAP));
  const s = $derived(halfOf(beside.right ?? GAP));
  const plain = $derived(message.tone === 'plain');
  /** Which stones there are. Where the neighbours are changes all the time, and whether there are any hardly ever. */
  const kinds = $derived(`${last.left} ${last.right} ${cap} ${bare} ${plain}`);
  const lit = $derived(message.tone === 'part' ? message.value : plain ? 0 : 1);

  /** The head of an arch beside a card, with the stone above it. */
  const HEAD = { w: BAY + 2 * LAP, h: BAY / 2 + OVER } as const;
  const HALF = { w: GAP / 2 + LAP - 1, h: DECK - CROWN + GAP / 2 } as const;

  let root: HTMLElement;
  let shown = $state<HTMLElement>();
  let back = $state<HTMLElement>();
  let bareWall = $state<HTMLElement>();
  const moving = new Moving(['w', 'h', 'k'], ['h']);

  type Values = Record<'w' | 'h' | 'k', number>;
  /** Everything here goes in straight lines. What gets narrower than nothing on the way is behind a pier or a wall then. */
  const plan = ({ w, h, k }: Values): Stones => {
    const top = BOTTOM + h + EDGE;
    const aside = SIDE * k;
    const gate = aside - PIER + 2 * LAP;
    const level = w - 2 * (aside + cap);
    // Coloured stones stand a little over the opening, so that nothing shows between the two.
    const over = plain ? 0 : 1;
    const low = {
      'cap l': { box: { l: aside, b: 0, w: cap, h: BOTTOM + 1 }, size: { w: cap, h: BOTTOM + 1 } },
      'cap r': { box: { l: w - aside - cap, b: 0, w: cap, h: BOTTOM + 1 }, size: { w: cap, h: BOTTOM + 1 } },
      level: { box: { l: aside + cap - LAP, b: SPAN - over, w: level + 2 * LAP, h: BAND + over } },
    };
    const end = (out: boolean) => (out ? 1 : k) * END.w;
    const [el, er] = [end(last.left), end(last.right)];
    return {
      'low l': { box: { l: PIER - LAP, b: DECK - HEAD.h, w: gate, h: HEAD.h }, size: HEAD },
      'low r': { box: { l: w - PIER + LAP - gate, b: DECK - HEAD.h, w: gate, h: HEAD.h }, size: HEAD },
      'high l': { box: { l: PIER - LAP, b: top - HEAD.h, w: gate, h: HEAD.h }, size: HEAD },
      'high r': { box: { l: w - PIER + LAP - gate, b: top - HEAD.h, w: gate, h: HEAD.h }, size: HEAD },
      'pier l': { box: { l: 0, b: 0, w: PIER, h: top - 1 } },
      'pier r': { box: { l: w - PIER, b: 0, w: PIER, h: top - 1 } },
      wall: { box: { l: aside, b: BOTTOM, w: w - 2 * aside, h: h + EDGE - 1 } },
      ...low,
      ...Object.fromEntries(Object.entries(low).map(([name, stone]) => [`lit ${name}`, stone])),
      'half l': { box: { l: -HALF.w, b: DECK - HALF.h, ...HALF }, size: HALF },
      'half r': { box: { l: w, b: DECK - HALF.h, ...HALF }, size: HALF },
      'end l': { box: { l: -el, b: top - END.h, w: el, h: END.h }, size: END },
      'end r': { box: { l: w, b: top - END.h, w: er, h: END.h }, size: END },
      edge: { box: { l: 0, b: top - EDGE, w, h: EDGE } },
    };
  };

  const MORE = 1200;
  /** The coloured stones, from one foot of the low arch to the other. */
  const stretch = ({ w, k }: Values) => {
    const l = SIDE * k + FOOT - BAND;
    return { l, w: w - 2 * l };
  };
  function layLit() {
    if (!shown || !back) return;
    const { l, w } = stretch(moving.target);
    // Only its right edge cuts anything off. To the left it is longer than any card.
    shown.style.left = `${l - MORE}px`;
    back.style.left = `${MORE - l}px`;
    shown.style.width = `${w + MORE}px`;
    shown.style.setProperty('--way', `${w}px`);
  }

  /** Apps that go or come back, and the wall that is there instead of them. */
  let covering: Animation[] = [];
  function coverApps({ ms, now, at }: Course<keyof Values> = moving.course()) {
    for (const animation of covering) animation.cancel();
    covering = [];
    if (!bareWall) return;
    const edge = (t: number) => at(t).w;
    const { running, wall } = cover(dock, edge, ms, now);
    covering = running;
    if (!wall) return;
    const most = Math.max(1, ...wall.map(([from, to]) => to - from));
    bareWall.style.width = `${most}px`;
    const frames = wall.map(([from, to]) => ({ opacity: 1, transform: `translateX(${(from - LAP).toFixed(2)}px) scaleX(${(to > from ? (to - from + LAP + 0.5) / most : 0).toFixed(5)})` }));
    covering.push(play(bareWall, frames, { duration: ms, fill: 'both' }, now));
  }
  const names = $derived(bare && dock.apps ? `${dock.apps.apps.map((app) => app.name).join()} ${dock.apps.more !== null}` : '');
  $effect(() => {
    if (!names) return;
    // The new ones say where they stand while the page is being updated.
    queueMicrotask(coverApps);
  });

  // Neighbours come and go, and a longer title makes another arch.
  $effect(() => {
    void kinds;
    untrack(() => {
      moving.wear(new Map([...root.querySelectorAll<HTMLElement>('[data-stone]')].map((el) => [el.dataset.stone!, el])), plan);
      moving.join();
      layLit();
    });
  });

  // A menu may be narrower than the row it stands on, and the deck would end before its neighbours begin.
  onMount(() => {
    const island = root.closest<HTMLElement>('[data-island]');
    $effect(() => {
      if (!bare) island?.style.setProperty('--arches-row', `${width}px`);
    });
    return () => {
      island?.style.removeProperty('--arches-row');
      for (const animation of covering) animation.cancel();
    };
  });

  export const set: SurfaceApi['set'] = ({ w, h }) => {
    moving.set({ w, h, k: h > ROW ? 1 : 0 });
    layLit();
    if (bare) coverApps();
  };
  export const target: SurfaceApi['target'] = () => moving.target;
  export const morph: SurfaceApi['morph'] = ({ w, h }, pace, now = clock()) => {
    const across = acrossOf(pace);
    const course = moving.to({ w: [w, across], h: [h, upOf(pace)], k: [h > ROW ? 1 : 0, across] }, now);
    layLit();
    if (bare) coverApps(course);
    if (!shown || !back) return [];
    // The end of what is lit stays at its share of the way, however wide the arch is at the moment.
    const end = stretch(moving.target);
    const share = untrack(() => lit);
    const by = (values: Values) => {
      const here = stretch(values);
      return here.l - end.l + share * (here.w - end.w);
    };
    moving.slide(shown, by);
    moving.slide(back, (values) => -by(values));
    return [];
  };
</script>

{#snippet head(side: 'low l' | 'low r' | 'high l' | 'high r')}
  <b data-stone={side}><svg viewBox="0 {-HEAD.h} {HEAD.w} {HEAD.h}">
    <path class="arches-stone" d="{archPath(LAP, BAY, BAY / 2, 0)}H{HEAD.w}V{-HEAD.h}H0V0Z" />
    <path class="arches-edge" d="M0 {-HEAD.h}H{HEAD.w}V{EDGE - HEAD.h}H0Z" />
  </svg></b>
{/snippet}

{#snippet half(side: 'l' | 'r', round: number)}
  <b data-stone="half {side}" class={{ flip: side === 'l' }}><svg viewBox="0 {-HALF.h} {HALF.w} {HALF.h}">
    <path class="arches-stone" d="M{-LAP} 0V{EDGE - HALF.h}H0V{-HALF.h}H{GAP / 2}V{EDGE - HALF.h}H{HALF.w}V{-GAP / 2}H{round}A{round} {round} 0 0 0 0 {round - GAP / 2}V0Z" />
    <path class="arches-edge" d="M{-LAP} {-HALF.h}H{HALF.w}V{EDGE - HALF.h}H{-LAP}Z" />
    <g class="arches-far {side}">
      <path class="arches-stone" d="M{HALF.w - 1} {1 - HALF.h}H{FAR}V{-GAP / 2}H{HALF.w - 1}Z" />
      <path class="arches-edge" d="M{HALF.w - 1} {-HALF.h}H{FAR}V{EDGE - HALF.h}H{HALF.w - 1}Z" />
    </g>
  </svg></b>
{/snippet}

{#snippet end(side: 'l' | 'r')}
  <b data-stone="end {side}" class={{ flip: side === 'l' }}><svg viewBox="0 {-END.h} {END.w} {END.h}">
    <path class="arches-stone" d={CORNICE} />
    <path class="arches-edge" d="M{-LAP} {-END.h}H{END.w}V{EDGE - END.h}H{-LAP}Z" />
  </svg></b>
{/snippet}

{#snippet low(prefix: string)}
  {#each ['l', 'r'] as side (side)}
    <b data-stone="{prefix}cap {side}" class={{ flip: side === 'r' }}><svg viewBox="0 {-BOTTOM - 1} {cap} {BOTTOM + 1}">
      {#if !prefix}<path class="arches-stone" fill-rule="evenodd" d="M0 0V{-BOTTOM - 1}H{cap}V0Z{springPath(reach)}V0Z" />{/if}
      <path class="arches-band" d={springPath(reach, BAND / 2 - 0.5)} />
    </svg></b>
  {/each}
  <i data-stone="{prefix}level" class="arches-level"></i>
{/snippet}

<div class={['arches-building', message.tone, { bare, seek: open && face === 'card' && id === 'music' }]} style:--v={lit} bind:this={root} aria-hidden="true">
  {#if bare}
    <i class="arches-gone" bind:this={bareWall}></i>
  {:else}
    {@render head('low l')}
    {@render head('low r')}
    {@render head('high l')}
    {@render head('high r')}
    <i data-stone="pier l"></i>
    <i data-stone="pier r"></i>
  {/if}
  {#if !last.left}{@render half('l', r)}{/if}
  {#if !last.right}{@render half('r', s)}{/if}
  {#if !bare || last.left}{@render end('l')}{/if}
  {#if !bare || last.right}{@render end('r')}{/if}
  {#if !bare}
    <i data-stone="wall"></i>
    {@render low('')}
    {#if !plain}<div class="arches-lit" bind:this={shown}><div bind:this={back}>{@render low('lit ')}</div></div>{/if}
    <i data-stone="edge" class="arches-edge"></i>
  {/if}
</div>

<style>
  .arches-building {
    position: absolute;
    bottom: -20px;
    left: 0;
    pointer-events: none;
  }

  [data-stone] {
    display: block;
    position: absolute;
    overflow: visible;
    transform-origin: 0 100%;
  }

  i {
    background: var(--stone, var(--surface));
    transition: background-color 100ms linear;
  }

  /* A stretch of wall with nothing in it, as high as the deck. */
  .arches-gone {
    position: absolute;
    bottom: 0;
    left: 0;
    box-sizing: border-box;
    height: 75px;
    border-top: 3px solid var(--accent-soft);
    opacity: 0;
    transform-origin: 0 100%;
  }

  .arches-stone {
    fill: var(--stone, var(--surface));
    transition: fill 100ms linear;
  }

  .arches-edge {
    background: var(--accent-soft);
    fill: var(--accent-soft);
  }

  /* A drawing has a box around it that moves: the browser cannot give the movement of a drawing to the graphics card. */
  b > svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .flip > svg {
    transform: scaleX(-1);
  }

  /* ---- the coloured stones ---- */
  .arches-band {
    fill: none;
    stroke: var(--accent-soft);
    stroke-width: 6;
  }

  .plain .arches-band {
    stroke: none;
  }

  :not(.plain) > .arches-level {
    background: var(--accent-soft);
  }

  .arches-lit,
  .arches-lit > div {
    position: absolute;
    bottom: 0;
    height: 24px;
  }

  .arches-lit {
    overflow: clip;
    transform: translateX(calc((var(--v) - 1) * var(--way)));

    & > div {
      transform: translateX(calc((1 - var(--v)) * var(--way)));
    }

    & .arches-band {
      stroke: var(--accent);
    }

    & .arches-level {
      background: var(--accent);
    }
  }

  .warn > .arches-lit {
    & .arches-band {
      stroke: var(--low);
    }

    & .arches-level {
      background: var(--low);
    }
  }
</style>
