<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { reducedMotion } from '$design/motion';
  import { NUB } from '$design/morph';
  import { acrossOf, upOf } from '$design/spring';
  import type { SurfaceApi, SurfaceProps } from '../contract';
  import { PlaneMotion } from './planes';
  import { crestsOf, NOTHING, RowReader } from './rows.svelte';
  import { CELL, CLOSED, CRACK, CREST, HUSH, island, PEAK, peaksOf, perched as raised, RIDGE, ROW, type Crest } from './stone';

  /** Cut stone: leaning blocks in the row, one gem as a card, and the gem that rises out of an app. */
  const { dock, id, message, perched }: SurfaceProps = $props();

  /** The seams of this row, and what every stone between them says. */
  let reading = $state.raw(NOTHING);
  const cuts = $derived(reading.cuts);

  /** From back to front. Every stone of the row but the last one brings its own four planes. */
  const names = $derived.by(() => {
    const each = (name: string) => cuts.map((_, k) => `${name} ${k}`);
    const crown = ['crown-left', 'wing-left', 'edge'];
    const back = ['back-left', 'back-right'];
    if (perched) return ['neck', 'neck-left', 'neck-right', ...back, 'base', 'table', ...crown, 'crown-right', 'wing-right', 'foot'];
    return [
      ...back, ...each('base'), 'base', 'table', ...crown, ...each('edge'), 'crown-right', 'wing-right', ...each('side'), 'foot', ...each('foot'),
      'tip-left-low', 'tip-left', 'tip-right', 'tip-right-low',
    ];
  });

  const bare = $derived(id === 'apps' && !perched);
  const els = new Map<string, HTMLElement>();
  const known = (name: string) => (el: HTMLElement) => {
    els.set(name, el);
    return () => els.get(name) === el && els.delete(name);
  };

  // ---- an island: width, height, and its two tips ----
  // A word of its own: the dock moves all the time, and a stone that keeps its place has nothing to do then.
  const place = $derived(dock.standing(id));
  const tips = $derived<[number, number]>([place === 'first' || place === 'only' ? 1 : 0, place === 'last' || place === 'only' ? 1 : 0]);

  // ---- the card of an app: its size, where the app is, and how far it is out of the stone ----
  /** What the app is doing. The card takes its ridge along, also on the way back. */
  let seat = $state.raw(CLOSED);
  $effect.pre(() => {
    const { apps } = dock;
    if (perched && apps && dock.openId === 'apps') seat = (apps.apps[apps.chosen]?.seat ?? (apps.chosen < 0 ? null : apps.more)) ?? CLOSED;
  });
  const peaks = $derived(peaksOf(seat));
  const middle = $derived.by(() => {
    const at = dock.perch;
    return at && at.w > 0 ? Math.min(0.85, Math.max(0.15, (at.anchor.x - at.x + at.anchor.w / 2) / at.w)) : 0.5;
  });

  type Values = readonly [w: number, h: number, up: number, across: number, at: number, neck: number, cell: number];
  const cut = ([w, h, a, b, at, neck, cell]: Values) =>
    perched ? raised({ w, h, up: a, across: b, at, neck, cell, peak: peaks.length > 0 ? PEAK : 0 }) : island(w, h, [a, b], cuts);

  let root = $state<HTMLElement>();
  let reader: RowReader | undefined;
  let motion: PlaneMotion<Values> | undefined;
  let size = { w: 0, h: 0 };
  let aim: Values = [0, 0, 0, 0, 0, 0, 0];
  /** The size of the card, which it also has on its way back into the stone. */
  let full = { w: 0, h: 0 };

  function valuesFor(to: { w: number; h: number }): Values {
    if (!perched) return [to.w, to.h, ...tips, 0, 0, 0];
    const at = dock.perch;
    const inside = to.h === NUB;
    full = inside ? (full.w > 0 ? full : (at ?? to)) : to;
    const out = inside ? 0 : 1;
    return [full.w, full.h, out, out, (at?.anchor.x ?? 0) - (at?.x ?? 0), (at?.y ?? ROW) - ROW, at?.anchor.w ?? CELL];
  }

  onMount(() => {
    motion = new PlaneMotion<Values>(els, cut, aim);
    const row = root?.closest('[data-island]')?.querySelector<HTMLElement>("[data-part='row']");
    if (row && ['battery', 'load', 'system'].includes(id)) reader = new RowReader(id, row, (next) => (reading = next));
    reader?.read();
    if (size.w > 0) set(size);
    return () => reader?.stop();
  });
  const follow = () => (reducedMotion() ? set(size) : void morph(size, dock.theme.motion.slide));
  // The order changed and this one stands at an end now, or no longer.
  $effect(() => {
    void tips;
    if (!perched && size.w > 0) untrack(follow);
  });
  // Another device, or a longer word in the row: the seams are somewhere else now, or there is one more.
  $effect(() => {
    if (perched || cuts.length === 0) return;
    // Its planes have to be in the page first.
    void tick().then(() => {
      if (!motion || size.w === 0) return;
      if (motion.moving) follow();
      else motion.set(aim);
    });
  });
  // The card went to another app. It may be as large as before, and still stands somewhere else.
  $effect(() => {
    if (!perched || !dock.perch || dock.openId !== 'apps') return;
    untrack(() => {
      if (size.w > 0 && size.h !== NUB && valuesFor(size).some((v, i) => v !== aim[i])) follow();
    });
  });

  export const set: SurfaceApi['set'] = (to) => {
    size = to;
    if (perched && to.h === NUB) full = { w: 0, h: 0 };
    if (to.h === ROW) reader?.read();
    motion?.set((aim = valuesFor(to)));
  };
  export const morph: SurfaceApi['morph'] = (to, pace, now) => {
    size = to;
    if (to.h === ROW) reader?.read();
    const [across, up] = [acrossOf(pace), upOf(pace)];
    return motion?.to((aim = valuesFor(to)), [across, up, perched ? up : across, across, across, up, across], now) ?? [];
  };
  export const target: SurfaceApi['target'] = () => size;

  const crests = $derived<readonly Crest[]>(perched ? [{ tone: 'plain', at: middle, tall: RIDGE * HUSH }] : crestsOf(id, message, reading));
  /** A card about an app needs the room above the others. */
  const room = $derived(!perched && dock.openId === 'apps' ? 0.5 : 1);
  /** Where a ridge is highest. For a song or a download that is how far it has come. */
  const p = $derived(Math.min(0.99, Math.max(0.01, crests[0]!.at)));
  /** A song that simply goes on moves the peak by less than a pixel at a time. That is not worth a movement. */
  let ticks = $state(false);
  let before = 0;
  $effect.pre(() => {
    void room;
    ticks = p !== before && Math.abs(p - before) < 0.02;
    before = p;
  });
</script>

{#if !bare}
  <div class={['facet-stone', perched && seat.pose, { ticks }]} style:--crack="{CRACK}px" bind:this={root} aria-hidden="true">
    {#each crests as { tone, tall, at }, k (k)}
      <div class={['plane', 'ridge', tone]} style:--p={k === 0 ? p : at} style:--tall={(tall / RIDGE) * room} {@attach known(perched ? 'ridge' : `ridge ${k}`)}>
        {#if peaks.length > 0}
          <svg viewBox="0 0 100 {RIDGE}" preserveAspectRatio="none">
            {#each peaks as { from, to, at, tall, active }, i (i)}
              {const y = $derived(RIDGE * (1 - tall / PEAK))}
              {const foot = $derived(from + (to - from) * CREST)}
              <polygon class={['turned', seat.pose, { active }]} points="{from * 100},{RIDGE} {at * 100},{y} {to * 100},{RIDGE}" />
              <polygon class={['lit', seat.pose, { active }]} points="{from * 100},{RIDGE} {at * 100},{y} {foot * 100},{RIDGE}" />
            {/each}
          </svg>
        {:else}
          <b></b><i></i><s></s>
        {/if}
      </div>
    {/each}
    {#each names as name (name)}<div class={['plane', name.split(' ')[0]]} {@attach known(name)}></div>{/each}
  </div>
{/if}

<style>
  .facet-stone {
    /* Here and not for the whole dock: a song brings its own accent. */
    --ridge-lit: var(--accent);
    --ridge-turned: color-mix(in oklab, var(--accent), #000 30%);
    position: absolute;
    bottom: 0;
    left: 0;
    width: 0;
    height: 0;
  }

  .plane {
    position: absolute;
    background: var(--stone);
  }

  /* The large plane in front answers the hand, on all the stones of an island at once. */
  .base,
  .table {
    background: var(--plane, var(--stone));
  }

  /* The light comes from the upper left. */
  .crown-left {
    background: var(--stone-bright);
  }

  .edge,
  .wing-left,
  .back-left,
  .tip-left {
    background: var(--stone-lit);
  }

  .crown-right,
  .tip-right,
  .tip-left-low {
    background: var(--stone-turned);
  }

  .wing-right,
  .back-right,
  .tip-right-low,
  .foot {
    background: var(--stone-dark);
  }

  /* A card about an app stands on that app: its stone goes on upwards, in the tone of its ridge. */
  .neck,
  .neck-left,
  .neck-right {
    background: var(--shut-lit);
    transition: background-color 120ms linear;
  }

  .neck-left {
    background: color-mix(in oklab, var(--shut-lit), var(--to-light));
  }

  .neck-right {
    background: var(--shut-dark);
  }

  .running {
    --neck: var(--peak-lit);
  }

  .focused {
    --neck: var(--front-neck);
  }

  .attention {
    --neck: var(--warm-lit);
  }

  .running,
  .focused,
  .attention {
    & > .neck {
      background: var(--neck);
    }

    & > .neck-left {
      background: color-mix(in oklab, var(--neck), var(--to-light));
    }

    & > .neck-right {
      background: color-mix(in oklab, var(--neck), var(--to-under));
    }
  }

  /* ---- the ridge ---- */
  .ridge {
    background: none;
  }

  svg {
    display: block;
    width: 100%;
    height: 100%;
  }

  /* The peak stands where the song is, and what has been played lies in the light. */
  i,
  b,
  s {
    position: absolute;
    inset: 0;
    background: var(--stone-lit);
    clip-path: polygon(0 100%, 100% 0, 100% 100%);
    transform: scale(var(--p), var(--tall));
    transform-origin: 0 100%;
    transition: transform var(--spring-slide);
  }

  /* The two sides of a peak overlap by a pixel or two, wherever it stands. */
  i {
    right: -1px;
  }

  b {
    left: -2px;
    background: var(--stone-dark);
    clip-path: polygon(0 0, 100% 100%, 0 100%);
    transform: scale(calc(1 - var(--p)), var(--tall));
    transform-origin: 100% 100%;
  }

  .ticks :is(b, i) {
    transition: none;
  }

  /* A number that is always there has the ridge of an app that runs. */
  .set i {
    background: var(--peak-lit);
  }

  .set b {
    background: var(--peak-turned);
  }

  .part i {
    background: var(--ridge-lit);
  }

  .part b {
    background: var(--ridge-rest);
  }

  /* Ready: the stone is higher as a whole. */
  .full i {
    right: -3px;
    background: var(--ridge-lit);
    clip-path: polygon(0 100%, 3px 0, 100% 0, calc(100% - 3px) 100%);
    transform: scaleY(var(--tall));
  }

  .full b,
  .ridge:not(.full) s {
    display: none;
  }

  .full s {
    right: -3px;
    background: var(--ridge-turned);
    clip-path: polygon(100% 0, calc(100% - 3px) 100%, calc(100% - 38px) 100%);
    transform: scaleY(var(--tall));
  }

  /* Something is wrong: the ridge is cracked. */
  .warn i {
    right: 0;
    background: var(--low);
  }

  .warn b {
    left: var(--crack);
    background: var(--ridge-low);
    clip-path: polygon(0 100%, 2px 40%, 100% 100%);
  }

  /* ---- the ridge of an app ---- */
  .lit {
    fill: var(--peak-lit);
  }

  .turned {
    fill: var(--peak-turned);
  }

  /* The bright peak of the day is for the row: a card is as bright itself, and its ridge would be half a ridge. */
  .lit.active {
    fill: var(--front-neck);
  }

  .turned.active {
    fill: color-mix(in oklab, var(--front-neck), #000 30%);
  }

  .lit.attention {
    fill: var(--warm-lit);
  }

  .turned.attention {
    fill: var(--warm-turned);
  }
</style>
