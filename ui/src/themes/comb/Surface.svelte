<script lang="ts">
  import { untrack } from 'svelte';
  import type { Size } from '$design/layout';
  import { clock, play, reducedMotion } from '$design/motion';
  import { NUB } from '$design/morph';
  import { acrossOf, Spring, upOf } from '$design/spring';
  import type { SurfaceApi, SurfaceProps } from '../contract';
  import { chosenOf, isUp, ROW } from './cells';
  import { MEET, Meeting, PART } from './meeting';
  import { Moving, type Shape } from './moving';
  import { ahead, piecesOf, rimsOf, standPieces, stripOf, tileOf, trimmed } from './sheet';

  /**
   * A tile of the comb: pointed in the row, with cut corners on a card. What the island has to say lights up some of its
   * sides: the upper one as far as the song has played, all of it for good news, and the slanted ones when something
   * runs out.
   *
   * The one that stands on an app has that app cut out of its lower edge, or reaches down to it between its neighbours.
   */
  const { dock, id, message, open, face, perched }: SurfaceProps = $props();

  const placeOf = (id: string) => dock.order.findIndex((island) => island.id === id);
  const bare = $derived(id === 'apps' && !perched);
  const up = $derived(!perched && isUp(placeOf(id)));
  const warns = $derived(message.tone === 'warn');
  const tells = $derived((message.tone === 'part' || message.tone === 'full') && !(open && face === 'menu'));

  const TILE = piecesOf(tileOf({ w: 200, h: ROW }, ROW, true)).map((piece) => piece.name);
  const RIMS = rimsOf(tileOf({ w: 200, h: ROW }, ROW, true)).map((piece) => piece.name);
  const STAND = standPieces({ w: 200, h: 100, at: 100, low: true, joined: 1 }).map((piece) => piece.name);
  const names = $derived([...(warns && !perched ? RIMS : []), ...(perched ? STAND : [...TILE, 'strip'])]);

  let els = $state<HTMLElement[]>([]);
  let root = $state<HTMLElement>();
  /**
   * For a card that stands on an app: `x` is its left edge from the left edge of the apps, `joined` how far it is joined
   * to its app, and `spread` how far it has come from the width of the app to its own.
   */
  const moving = new Moving('w', 'h', 'x', 'spread', 'joined');
  /** Height of the card, once there was one. */
  let card = ROW;
  /** The app the card stands on, and the place it grows from. */
  const meeting = new Meeting();
  let from = { x: 0, w: 0 };
  const mix = (a: number, b: number, p: number) => a + (b - a) * p;
  const wide = ({ x, w, spread }: { x: number; w: number; spread: number }) => {
    const p = ahead(spread);
    return { x: mix(from.x, x, p), w: mix(from.w, w, p) };
  };

  const shape: Shape<'w' | 'h' | 'x' | 'spread' | 'joined'> = ({ h, joined, ...rest }, time) => {
    if (perched) {
      const { x, w } = wide(rest);
      const { at, low, out } = meeting.at(time);
      // An app comes up as fast as the card does. What reaches down to one is there as soon as the card is high enough.
      return standPieces({ w, h: h < 3 ? 0 : h, at: at - x, low, joined: low ? out : Math.max(0, joined) * out });
    }
    const tile = tileOf({ w: rest.w, h }, card, up);
    return [
      ...(warns ? rimsOf(tile) : []),
      ...piecesOf(warns ? trimmed(tile) : tile),
      { name: 'strip', box: stripOf(tile, id === 'music' && face === 'card', card) },
    ];
  };

  // Pieces come and go with what the island has to say, and it may be moved to the other row.
  $effect(() => {
    void up;
    const worn = new Map(names.map((name, i) => [name, els[i]!]));
    untrack(() => moving.wear(worn, shape));
  });

  /** Where the card is going to stand, and on which app. */
  const ground = () => {
    const { perch } = dock;
    if (!perch) return { x: 0, from: { x: 0, w: 0 }, app: { at: 0, low: true } };
    const { x, w } = perch.anchor;
    return { x: perch.x, from: { x, w }, app: { at: x + w / 2, low: !chosenOf(dock.apps, placeOf('apps')).up } };
  };

  /** The card of an app begins at nothing, on the line it stands on. */
  const high = ({ h }: Size) => (perched && h <= NUB ? 0 : h);
  let stands = false;

  export const set: SurfaceApi['set'] = (size) => {
    if (size.h > ROW) card = size.h;
    const h = high(size);
    const place = ground();
    from = place.from;
    meeting.set(place.app);
    stands = h > 0;
    moving.set({ w: size.w, h, x: place.x, spread: stands ? 1 : 0, joined: stands ? 1 : 0 });
  };
  export const target: SurfaceApi['target'] = () => moving.target;
  export const morph: SurfaceApi['morph'] = (size, pace, now = clock()) => {
    const { w } = size;
    const h = high(size);
    const [across, upwards] = [acrossOf(pace), upOf(pace)];
    if (h > ROW) card = h;
    if (!perched) return moving.to({ w: [w, across], h: [h, upwards] }, now);
    if (stands && h > 0) return follow(now), moving.to({ w: [w, across], h: [h, upwards] }, now);
    const place = ground();
    from = place.from;
    stands = h > 0;
    const to = stands ? 1 : 0;
    return moving.to({ ...(stands ? { w, x: place.x } : {}), h: [h, upwards], spread: [to, across], joined: [to, upwards] }, now);
  };

  /** The card moves on to another app without closing, or its own app has moved. */
  function follow(now: number): void {
    const { x, app } = ground();
    if (reducedMotion()) return meeting.set(app), moving.set({ x });
    const hops = meeting.go(app, now);
    if (!hops && moving.target.x === x) return;
    const { slide } = dock.theme.motion;
    const at = moving.at(now);
    if (hops && at.spread < 0.999) {
      // It was still growing, and sets off from where it is. The box around it has not come as far, so both catch up.
      const is = wide(at);
      const spring = new Spring(slide, is.x - mix(from.x, at.x, at.spread), 0);
      const ms = spring.settle(0.2);
      for (const el of [root, root?.closest('[data-island]')?.querySelector('[data-part=card]')])
        if (el) play(el, [{ translate: `${spring.from}px 0px` }, { translate: '0px 0px' }], { duration: ms, easing: spring.easing(ms) }, now);
      moving.to({ ...is, spread: 1 }, now);
    }
    moving.to({ x: [x, slide] }, now, hops ? PART + MEET : 0);
  }
  $effect(() => {
    if (!perched || !open || !dock.perch) return;
    void dock.apps;
    untrack(() => stands && follow(clock()));
  });
</script>

{#if !bare}
  <div class={['comb-tile', { up, open }]} bind:this={root} style:--v={message.tone === 'full' ? 1 : message.value} aria-hidden="true">
    {#each names as name, i (name)}
      <div class={[...name.split(' ').map((part) => `comb-${part}`), { gone: name === 'strip' && !tells }]} bind:this={els[i]}></div>
    {/each}
  </div>
{/if}

<style>
  .comb-tile > * {
    position: absolute;
    bottom: 0;
    left: 0;
    background: var(--comb-tile, var(--surface));
    pointer-events: none;
    transform-origin: 0 100%;
  }

  .comb-tl {
    clip-path: polygon(89.29% 0, 100% 0, 100% 100%, 5% 100%, 0 94.34%);
  }

  .comb-tr {
    clip-path: polygon(10.71% 0, 100% 94.34%, 95% 100%, 0 100%, 0 0);
  }

  .comb-bl {
    clip-path: polygon(5% 0, 100% 0, 100% 100%, 89.29% 100%, 0 5.66%);
  }

  .comb-br {
    clip-path: polygon(0 0, 95% 0, 100% 5.66%, 10.71% 100%, 0 100%);
  }

  .comb-bl.comb-foot {
    clip-path: polygon(0 0, 100% 0, 100% 100%, 89.29% 100%, 0 23.08%);
  }

  .comb-br.comb-foot {
    clip-path: polygon(0 0, 100% 0, 100% 23.08%, 10.71% 100%, 0 100%);
  }

  .comb-tile > .comb-rim {
    background: var(--low);
    transition: background-color 120ms linear;

    &.comb-tl {
      clip-path: polygon(71.43% 0, 100% 0, 28.57% 100%, 0 100%);
    }

    &.comb-tr {
      clip-path: polygon(0 0, 28.57% 0, 100% 100%, 71.43% 100%);
    }

    &.comb-bl {
      clip-path: polygon(0 0, 28.57% 0, 100% 100%, 71.43% 100%);
    }

    &.comb-br {
      clip-path: polygon(71.43% 0, 100% 0, 28.57% 100%, 0 100%);
    }
  }

  /* On the card it is said in words. */
  .comb-tile.open > .comb-rim {
    background: var(--comb-tile, var(--surface));
  }

  /* The upper side, as far as it is lit. Its ends lean like the sides of the tile. */
  .comb-tile > .comb-strip {
    overflow: clip;
    background: var(--seat);
    clip-path: polygon(0 0, calc(100% - 2.3px) 0, 100% 100%, 2.3px 100%);
    transition: opacity 120ms linear;
  }

  .comb-strip::before {
    position: absolute;
    inset: 0 -2px 0 0;
    background: var(--accent);
    content: '';
    transform: translateX(calc((var(--v) - 1) * 100%)) skewX(30deg);
    transform-origin: 100% 100%;
  }

  .comb-tooth {
    clip-path: polygon(0 0, 100% 0, 74.1% 100%, 25.9% 100%);
  }

  .comb-tile > .gone {
    opacity: 0;
  }
</style>
