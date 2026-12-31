<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { Dock } from '$design/dock.svelte';
  import { clock, play, reducedMotion, Track } from '$design/motion';
  import { partTransform } from '$design/slab';
  import { bake } from '$design/spring';
  import type { TransitionConfig } from 'svelte/transition';
  import type { AppsView } from '../contract';
  import {
    BEHIND, BELL, BREAKER, CALM, CREST, crestOf, ess, FALL, FALLING, FOAM, FOAM_LINE, FRONT, layersOf, LINE, neck, OWN, placeOf, REACH, RISING, roomOf,
    ROW, START_WAVE, STARTING, SWELL, TAIL, TROUGH, type Crest,
  } from './sea';
  import { shapeOf } from './shape';
  import { seaOf } from './pointer.svelte';

  /**
   * The water under the apps, all of it: calm, with a wave for every app that runs. It is drawn once, from the start
   * button, because it has to lie in front of the cards and pictures that come up behind it and behind every icon.
   */
  const { dock, apps }: { dock: Dock; apps: AppsView } = $props();
  const sea = untrack(() => seaOf(dock));

  const ends = $derived(shapeOf('apps', dock.standing('apps')));
  const all = $derived([...apps.apps, ...(apps.more ? [{ name: 'more', seat: apps.more }] : [])]);
  const carded = $derived(dock.openId === 'apps');

  /** Foam begins on the line of the calm water and is thickest at the top. */
  const stand = ({ rise, half }: Crest, foam = 0) => {
    const up = rise > 0 && foam > 0 ? LINE : 0;
    return `translateY(${-up}px) scale(${(half / BELL.half).toFixed(4)}, ${((rise > 0 ? rise + foam - up : 0) / BELL.rise).toFixed(4)})`;
  };
  const most = (index: number) => roomOf(index, all.length, carded ? apps.chosen : null);
  const own = (index: number, name: string, seat: AppsView['apps'][number]['seat']): Crest => {
    if (carded && apps.chosen === index) return { rise: 0, half: 28 };
    return seat.pose === 'closed' && sea.starting.has(name) ? { rise: STARTING, half: 24 } : crestOf(seat, 0, most(index));
  };
  /** The windows of an app are on show. A name needs nothing: it is only there for an app without a wave. */
  const pictured = $derived(!carded && apps.chosen >= 0 && dock.reach?.id === 'apps' ? dock.reach : null);
  /**
   * The neck begins this far up in the wave, which rises a little under the pointer. It ends at the edge the windows
   * come up from, and not behind it: it lies in front of them. `--behind` in the stylesheet is the same.
   */
  const DIP = 8;
  const BEHIND_WAVE = 5;
  /** Right under the pictures a breaker ducks. */
  const ducks = (index: number) => {
    const at = placeOf(apps, index);
    return pictured !== null && at > pictured.x - BREAKER.left && at < pictured.x + pictured.w + BREAKER.left;
  };
  /** The bay an app is drowned in, down to the inner edge of its line. */
  const BASIN = 'M3 3C8.500 3 10.500 7.500 10.500 15V24C10.500 36 18 42 32 42S53.500 36 53.500 24V15C53.500 7.500 55.500 3 61 3Z';
  /** The bay is under the start button, so there is no hill. */
  const flat = $derived(carded && apps.chosen < 0);
  /** Where the hill ends while the bay is there, and from where it is higher than the calm water while it is not. */
  const bank = $derived(ends.first ? 1 : -2);
  const DRY = 10;
  const shore = (end: boolean) => (end ? { reach: TAIL, foot: 0 } : { reach: REACH, foot: TROUGH });

  /** Another wave comes up from behind the one in front of it. */
  function swell(_: Element): TransitionConfig {
    return { duration: reducedMotion() ? 0 : 130, css: (t) => `scale: 1 ${ess(t).toFixed(3)}` };
  }
  /** A breaker leans back, then falls over. */
  function breaks(_: Element): TransitionConfig {
    return { duration: reducedMotion() ? 0 : 420, css: (t) => `transform: skewX(${(26 * (1 - ess(t * 1.1))).toFixed(2)}deg) scaleY(${ess(Math.min(1, t * 1.3)).toFixed(3)})` };
  }
  /** A thread of water that gets thicker, so the windows hang together with the wave from the start. */
  function pull(_: Element): TransitionConfig {
    return { duration: reducedMotion() ? 0 : 160, css: (t) => `transform: scaleX(${Math.sin((t * Math.PI) / 2).toFixed(3)})` };
  }
  function sinks(_: Element, { ms = 240 } = {}): TransitionConfig {
    return { duration: reducedMotion() ? 0 : ms, css: (t) => `transform: scaleY(${ess(t).toFixed(3)})` };
  }
  /** It sinks when nobody asks any more. If it was only for an app that has its own again, there is no second one. */
  const calms = (el: Element) => sinks(el, { ms: all.some(({ seat }) => seat.pose === 'attention') ? 0 : 240 });

  // ---- the wave in front: one, and it runs from app to app ----
  let front: HTMLElement;
  const x = new Track(0);
  const rise = new Track(0);
  let run: Animation | undefined;
  /** As high as this the app has a wave of its own, and the large one comes out of it and goes back into it. */
  let low = 0;
  const wave = (x: number, rise: number, speed = 0) => {
    // It leans into the way it goes, and is lower while it is fast.
    const fast = Math.min(1, Math.abs(speed) / 1.6);
    return {
      transform: `translateX(${x.toFixed(2)}px) skewX(${(-Math.sign(speed) * 30 * fast).toFixed(2)}deg) scale(1, ${((rise * (1 - 0.22 * fast)) / FRONT.rise).toFixed(4)})`,
      opacity: Math.min(1, Math.max(0, (rise - low) / 5)).toFixed(3),
    };
  };
  let placed = false;
  /** Who had a place in the row, and who was in front. */
  let known = new Set<string>();
  let last = '';
  $effect(() => {
    const names = apps.apps.map(({ name }) => name);
    const drowned = carded && apps.chosen === apps.front;
    const shown = apps.front >= 0 && !drowned;
    const at = apps.front >= 0 ? placeOf(apps, apps.front) : x.target;
    const follow = apps.drag?.index === apps.front;
    untrack(() => {
      const now = clock();
      const under = rise.at(now).position < low + 0.5;
      // An app that finds no place any more is gone at once, with its icon and its water. It comes back the same way.
      const jumps = (last !== '' && !shown && !drowned && !names.includes(last)) || (shown && under && !known.has(names[apps.front]!));
      known = new Set(names);
      last = names[apps.front] ?? '';
      if (!shown) low = drowned ? 0 : OWN.focused;
      const high = shown ? FRONT.rise : low;
      if (placed && !jumps && x.target === at && rise.target === high) return;
      run?.cancel();
      Object.assign(front.style, wave(at, high));
      if (!placed || jumps || reducedMotion()) {
        placed = true;
        x.set(at);
        rise.set(high);
        return;
      }
      // It is not on its way from anywhere while it is under water.
      if (follow || under) x.set(at);
      const spec = dock.theme.motion.slide;
      const [across, up] = [x.to(at, spec, now), rise.to(high, spec, now)];
      const ms = Math.max(across.settle(0.2), up.settle(0.2));
      if (ms > 0) run = play(front, bake(ms, (t) => { const { position, velocity } = across.at(t); return wave(position, up.at(t).position, velocity); }), { duration: ms }, now);
    });
  });

  // ---- the swell under the pointer ----
  const FAR = 96;
  const LOW = { l: 0, b: 0, w: FAR, h: 20 };
  let root: HTMLElement;
  onMount(() => {
    const rising = root.querySelectorAll<HTMLElement>('.rising');
    const falling = root.querySelectorAll<HTMLElement>('.falling');
    return sea.join((at, lift) => {
      const { width } = apps;
      const x = at - (dock.x('apps') ?? 0);
      const [lo, hi] = [ends.first ? 4 : FALL, width - (ends.last ? 4 : FALL)];
      const near = lift * Math.min(1, Math.max(0, (Math.min(x, width - x) + REACH) / 40));
      const top = Math.min(hi, Math.max(lo, x));
      const [l, r] = [Math.max(lo, top - FAR), Math.min(hi, top + FAR)];
      const high = SWELL * near;
      const over = (at: number) => high * ess(at < top ? (at - l) / Math.max(1, top - l) : (r - at) / Math.max(1, r - top));
      // The hill under the start button takes part as well.
      for (const el of root.querySelectorAll<HTMLElement>('.up, .down')) {
        const h = Number(el.dataset.h);
        el.style.transform = near === 0 ? '' : `scaleY(${((h + over(START_WAVE.at)) / h).toFixed(4)})`;
      }
      for (const [i, el] of rising.entries()) el.style.transform = partTransform({ l, b: 0, w: top - l + 0.5, h: high + (i === 0 ? LINE : 0) }, LOW, true);
      for (const [i, el] of falling.entries()) el.style.transform = partTransform({ l: top - 0.5, b: 0, w: r - top + 0.5, h: high + (i === 0 ? LINE : 0) }, LOW, true);
      // The waves float on the line, which comes up later than the water below it. Never higher than it is at their feet.
      const foot = (at: number) => Math.max(0, over(at) * (1 + LINE / high) - LINE);
      for (const el of root.querySelectorAll<HTMLElement>('[data-at]')) {
        const half = Number(el.dataset.half);
        const at = Number(el.dataset.at);
        el.style.translate = near === 0 ? '' : `0 ${-Math.min(foot(at - half), foot(at + half)).toFixed(2)}px`;
      }
    });
  });
</script>

{#snippet crest(size: Crest, look: string, foam = 0, clip = CREST)}
  <i class={['crest', look]} style:transform={stand(size, foam)} style:clip-path={clip}></i>
{/snippet}

<div class="tide-water" bind:this={root} aria-hidden="true" style:--calm="{CALM}px" style:--trough="{TROUGH}px" style:--deep="{BELL.deep}px" style:--dip="{DIP}px">
  {#each ['line', 'water'] as look (look)}
    {const thick = $derived(look === 'line' ? LINE : 0)}
    {const foot = $derived(ends.first ? 0 : TROUGH + thick - 0.5)}
    {const left = $derived(shore(ends.first))}
    {const right = $derived(shore(ends.last))}
    <div class={look}>
      <i class="flat" style:height="{CALM + thick}px" style:transform="scaleX({(apps.width - START_WAVE.at - FALL + 2) / 100})" style:left="{START_WAVE.at - 1}px"></i>
      <!-- Apps that come back into the row are there at once, and so is the water under them. -->
      <i style:height="{CALM + thick}px" style:left="{START_WAVE.at}px" style:width="{apps.width - START_WAVE.at - FALL}px"></i>
      <!-- The hill draws back from the bay under the start button before the bay is deep enough to fill its place. -->
      {#if look === 'water'}<i class="under" style:left="{bank}px" style:width="{START_WAVE.at - bank}px" style:height="{ends.first ? CALM : TROUGH}px" style:scale={ends.first && !flat ? `${(START_WAVE.at - DRY) / (START_WAVE.at - bank)} 1` : '1 1'}></i>{/if}
      {#if !ends.first}<i style:left="{-REACH}px" style:width="60px" style:height="{TROUGH + thick}px"></i>{/if}
      {const high = $derived(CALM + START_WAVE.rise + thick - foot)}
      {const wide = $derived(left.reach + START_WAVE.at + 0.5 + (ends.first ? thick * 2 : 0))}
      <i class="up" data-h={high} style:clip-path={RISING} style:left="{-left.reach - (ends.first ? thick * 2 : 0)}px" style:bottom="{foot}px" style:width="{wide}px" style:height="{high}px" style:scale={flat ? `${1 - (START_WAVE.at - bank) / wide} ${1 - START_WAVE.rise / high}` : '1 1'}></i>
      <i class="down" data-h={START_WAVE.rise + 0.5} style:clip-path={FALLING} style:left="{START_WAVE.at}px" style:bottom="{CALM + thick - 0.5}px" style:width="{START_WAVE.half}px" style:height="{START_WAVE.rise + 0.5}px" style:scale={flat ? '1 0' : '1 1'}></i>
      <div class="end" style:transform="translateX({apps.width}px)">
        {#if !ends.last}<i style:left="{REACH - 60}px" style:width="60px" style:height="{TROUGH + thick}px"></i>{/if}
        <i style:clip-path={FALLING} style:left="{-FALL}px" style:bottom="{right.foot + (ends.last ? 0 : thick - 0.5)}px" style:width="{right.reach + FALL + (ends.last ? thick * 2 : 0)}px" style:height="{CALM - right.foot + (ends.last ? thick : 0.5)}px"></i>
      </div>
      <i class="rising" style:clip-path={RISING}></i>
      <i class="falling" style:clip-path={FALLING}></i>
    </div>
  {/each}

  {#each all as { name, seat }, i (name)}
    {const mine = $derived(own(i, name, seat))}
    {const hidden = $derived(carded && apps.chosen === i)}
    <div class={['wave', seat.pose, { rest: seat === apps.more, held: apps.drag?.index === i, shows: apps.chosen === i && !carded, sunk: hidden, starts: seat.pose === 'closed' }]} style:transform="translateX({placeOf(apps, i)}px)">
      <b data-at={placeOf(apps, i)} data-half={mine.half}>
        {#each Array.from({ length: hidden ? 0 : layersOf(seat) }, (_, k) => layersOf(seat) - k) as layer (layer)}
          <span transition:swell>
            {@render crest(crestOf(seat, layer, most(i)), seat.segments[layer]?.active ? 'foam bright' : 'foam', FOAM_LINE, BEHIND)}
            {@render crest(crestOf(seat, layer, most(i)), 'band', 0, BEHIND)}
          </span>
        {/each}
        {#if seat.pose === 'attention' && !hidden}
          <span class={['breaker', { ducks: ducks(i) }]} in:breaks out:calms>
            <svg width={BREAKER.w} height={BREAKER.h} viewBox="0 0 {BREAKER.w} {BREAKER.h}" style:left="{-BREAKER.left}px" style:bottom="{CALM}px"><path d={BREAKER.path} /></svg>
          </span>
        {/if}
        {@render crest(mine, 'foam', FOAM_LINE, FOAM)}
        {@render crest(mine, 'body')}
      </b>
    </div>
  {/each}

  <div class="wave front" bind:this={front} style:transform-origin="0 {-CALM}px">
    <b data-at={apps.front < 0 ? -999 : placeOf(apps, apps.front)} data-half={FRONT.half}>
      {@render crest({ rise: FRONT.rise, half: most(apps.front) ?? FRONT.half }, 'foam bright', FRONT.foam, FOAM)}
      {@render crest({ rise: FRONT.rise, half: most(apps.front) ?? FRONT.half }, 'body')}
    </b>
  </div>

  {#if pictured}
    <!-- The windows of an app hang together with its wave. -->
    {const high = $derived(ROW + pictured.from - CALM - DIP - BEHIND_WAVE)}
    <div class="wave neck" style:transform="translateX({pictured.on.x + pictured.on.w / 2}px)">
      <span transition:pull style:clip-path={neck()} style:height="{high + 0.5}px"></span>
      <span class="inside" transition:pull style:clip-path={neck(LINE)} style:height="{high + LINE + 1.5}px"></span>
    </div>
  {/if}

  {#if carded && dock.anchor}
    <!-- The water opens around the app the card is about, and the wave behind comes down to it. -->
    <div class="wave bay" style:transform="translateX({dock.anchor.x + dock.anchor.w / 2}px)">
      <span class={all[apps.chosen]?.seat.pose ?? 'closed'} in:sinks out:sinks={{ ms: 150 }}>
        <!-- The line of the calm water goes all the way through. The brighter one lies on it, and begins and ends as nothing. -->
        <svg width="64" height="48" viewBox="0 0 64 48"><path class="opening" d="M3 0V3H61V0Z{BASIN}" /><path class="edge" d="{BASIN}M3 6C6.500 6 7.500 9 7.500 15V24C7.500 38 16 45 32 45S56.500 38 56.500 24V15C56.500 9 57.500 6 61 6V3H3Z" fill-rule="evenodd" /><path class="rim" d="{BASIN}M3 3C7.500 4.500 7.500 9 7.500 15V24C7.500 38 16 45 32 45S56.500 38 56.500 24V15C56.500 9 56.500 4.500 61 3Z" fill-rule="evenodd" /></svg>
      </span>
    </div>
  {/if}
</div>

<style>
  .tide-water {
    position: absolute;
    bottom: 0;
    left: 0;
    width: 0;
    height: 0;
    isolation: isolate;
    pointer-events: none;
  }

  .tide-water :where(i, b, span, .line, .water, .end, .wave, svg) {
    position: absolute;
    bottom: 0;
    left: 0;
    pointer-events: none;
  }

  .line i {
    background: var(--accent-soft);
  }

  .water i {
    background: var(--surface);
  }

  .flat {
    width: 100px;
    transform-origin: 0 100%;
    transition: transform var(--spring-slide);
  }

  .end {
    transition: transform var(--spring-slide);
  }

  i.rising,
  i.falling {
    bottom: var(--calm);
    width: 96px;
    height: 20px;
    transform: scale(0);
    transform-origin: 0 100%;
  }

  .up,
  .down,
  .under {
    transform-origin: 0 100%;
    transition: scale var(--spring-slide);
  }

  .under {
    transform-origin: 100% 100%;
  }

  i.crest {
    bottom: calc(var(--calm) - var(--deep));
    left: -40px;
    width: 80px;
    height: 50px;
    transform-origin: 50% calc(100% - var(--deep));
    transition: transform var(--spring-slide);
  }

  /* An app takes its wave along. In the hand it is where the hand is. */
  .wave {
    z-index: 1;
    transition: transform var(--spring-slide);
  }

  .wave.held {
    z-index: 2;
    transition: none;
  }

  /* The cell for the rest is where it is, or it would run across the apps that come back. */
  .wave.rest {
    transition: none;
  }

  .wave.focused {
    z-index: 3;
  }

  /* Below the bay that opens in its place. */
  .wave.sunk {
    z-index: 0;
  }

  .wave.front {
    z-index: 4;
    transition: none;
  }

  .wave.attention {
    z-index: 5;
  }

  /* Its lips lie on the feet of the waves beside it. */
  .wave.bay {
    z-index: 6;
  }

  .wave.neck {
    z-index: 0;
    transition: none;
  }

  .neck span {
    bottom: calc(var(--calm) + var(--dip));
    left: -25px;
    width: 50px;
    background: var(--accent-soft);
  }

  .neck .inside {
    background: var(--surface-raised);
  }

  .foam {
    background: var(--accent-mid);
    transition:
      transform var(--spring-slide),
      background-color 160ms linear;
  }

  .starts .foam {
    background: var(--accent-soft);
  }

  .bright {
    background: var(--accent);
  }

  .shows .foam {
    background: var(--ink);
  }

  .band {
    background: var(--accent-soft);
  }

  .body {
    background: var(--surface);
  }

  .wave span {
    transform-origin: 50% calc(-1 * var(--calm));
  }

  .breaker svg {
    fill: var(--seat-warm);
    transform-origin: 0 100%;
    transition: transform var(--spring-nudge);
  }

  .ducks svg {
    transform: scaleY(0.84);
  }

  .bay span {
    bottom: 0;
  }

  .bay svg {
    bottom: 0;
    left: -32px;
  }

  .edge {
    fill: var(--accent-soft);
  }

  .rim {
    fill: none;
  }

  .running .rim {
    fill: var(--accent-mid);
  }

  .focused .rim {
    fill: var(--accent);
  }

  .attention .rim {
    fill: var(--seat-warm);
  }

  .opening {
    fill: var(--surface-raised);
  }
</style>
