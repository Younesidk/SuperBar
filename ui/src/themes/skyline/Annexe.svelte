<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { Dock } from '$design/dock.svelte';
  import type { Size } from '$design/layout';
  import { clock, play, reducedMotion, Track } from '$design/motion';
  import { SlabMotion, type Box } from '$design/slab';
  import type { Seat } from '../../islands/apps/seat';
  import type { SurfaceApi } from '../contract';
  import { built, half, makeRoom, sunk, type Built } from './buildings';
  import { MAST, ROOF, roofOf, topFloor, widthOf, type Kind } from './city';
  import Lights from './Lights.svelte';
  import Roof from './Roof.svelte';

  /**
   * The card of an app is built in between its house and the top of its house. The top floor and the roof ride up on it,
   * and the walls below follow and carry it.
   */
  const { dock }: { dock: Dock } = $props();

  interface Owner {
    readonly kind: Kind;
    readonly name: string;
    readonly seat: Seat;
  }
  const NOBODY: Seat = { pose: 'closed', segments: [] };
  const now = $derived.by((): Owner | null => {
    const { apps, openId } = dock;
    if (!apps || openId !== 'apps') return null;
    if (apps.chosen < 0) return { kind: 'start', name: 'start', seat: NOBODY };
    const app = apps.apps[apps.chosen];
    return app ? { kind: 'app', ...app } : { kind: 'more', name: 'more', seat: apps.more ?? NOBODY };
  });
  /** On the way down it is still the same house. */
  let owner = $state.raw<Owner>({ kind: 'start', name: 'start', seat: NOBODY });
  $effect.pre(() => {
    if (now) owner = now;
  });

  const w = $derived(widthOf(owner.kind));
  const top = $derived(topFloor(owner.seat));

  let root: HTMLElement;
  let motion: SlabMotion | undefined;
  let size: Size = { w: 0, h: 0 };
  let plan: Built = { w: 1, h: 1, anchor: { x: 0, w: 1 }, top: 5, moving: true };

  const boxes: Record<string, (size: Size) => Box> = {
    body: (size) => built(plan, size).body,
    shade: (size) => {
      const { l, b, w, h } = built(plan, size).body;
      return { l: l + w - 4, b, w: 4, h };
    },
    edge: (size) => {
      const { l, b, w, h } = built(plan, size).body;
      return { l, b: b + h - 3, w, h: 3 };
    },
    // Behind the walls when it is not needed.
    column: (size) => {
      const { head, foot } = built(plan, size);
      return { l: head.l, b: 0, w: head.w, h: foot + 2 };
    },
    head: (size) => built(plan, size).head,
  };

  onMount(() => {
    const els = [...root.querySelectorAll<HTMLElement>('[data-box]')];
    const [a, b] = root.querySelectorAll<HTMLElement>('.nothing');
    motion = new SlabMotion({ parts: els.map((el) => ({ el, part: { name: el.dataset.box!, box: boxes[el.dataset.box!]! } })), shadows: [a!, b!] });
  });

  /** The house it stands on, from the left end of the row. */
  let at = Number.NaN;
  /** Where the roof is on the card. It goes to another house as fast as the card does. */
  const roofX = new Track(0);

  /** `moving`: between the house and the card. Otherwise it is a card that changes, and all of it counts. */
  function look(moving: boolean) {
    const { perch } = dock;
    if (!perch) return;
    plan = { w: perch.w, h: perch.h, anchor: { x: perch.anchor.x - perch.x, w: perch.anchor.w }, top, moving };
    at = perch.anchor.x;
    if (moving) roofX.set(plan.anchor.x);
  }

  /** The same card on another house, or with something else on it. True if it goes somewhere. */
  function turn(): boolean {
    const before = plan;
    const goes = dock.perch?.anchor.x !== at;
    look(before.moving && !goes);
    if (before.moving && goes && motion) {
      // It was still going up. The engine takes it from there as a card that is open, and shows what fits into the height
      // it counts, which is a little more than these walls have. They are on their way there.
      const { w, h } = motion.size();
      const { head, body } = built(before, { w, h });
      roofX.set(head.l - half - body.l);
      motion.set({ w: body.w, h: h + sunk(before, h) });
    }
    if (plan.anchor.x === roofX.target) return goes;
    const now = clock();
    const spring = roofX.to(plan.anchor.x, dock.theme.motion.slide, now);
    const ms = spring.settle(0.2);
    const head = root.querySelector<HTMLElement>('.head');
    if (head && ms > 0 && !reducedMotion())
      play(head, [{ translate: `${spring.from - spring.to}px 0px` }, { translate: '0px 0px' }], { duration: ms, easing: spring.easing(ms) }, now);
    return goes;
  }

  // The dock has moved under it, or its house has another top now.
  $effect(() => {
    const { perch } = dock;
    void top;
    untrack(() => {
      if (!now || !perch || size.w === 0) return;
      if (perch.anchor.x === at && perch.anchor.x - perch.x === plan.anchor.x && perch.anchor.w === plan.anchor.w && top === plan.top) return;
      turn();
      motion?.morph(size, dock.theme.motion.slide);
    });
  });

  export const set: SurfaceApi['set'] = (to) => (look(true), (size = to), motion?.set(to));
  let run = 0;
  export const morph: SurfaceApi['morph'] = (to, pace, now) => {
    const mine = ++run;
    if (now !== undefined) look(true);
    // What is on it has changed where it stands, so there has to be room for it. On its way to another house it waits.
    else if (!turn()) makeRoom(motion, to);
    size = to;
    const moves = motion?.morph(to, pace, now) ?? [];
    if (dock.openId === 'apps')
      void Promise.all(moves.map((move) => move.finished)).then(
        () => mine === run && (plan = { ...plan, moving: false }),
        () => {},
      );
    return moves;
  };
  export const target: SurfaceApi['target'] = () => size;
</script>

<div class={['skyline-annexe', owner.seat.pose]} bind:this={root} data-top={top} aria-hidden="true">
  <i class="nothing"></i><i class="nothing"></i>
  <div class="column skyline-house {owner.seat.pose}" data-box="column"></div>
  <div class="walls" data-box="body"></div>
  <div class="shade" data-box="shade"></div>
  <div class="edge" data-box="edge"></div>
  <div class="head skyline-house {owner.seat.pose}" data-box="head">
    {#if owner.seat.pose === 'attention'}<i class="mast" style:height="{MAST.high}px" style:width="{MAST.lamp}px"></i>{/if}
    <span class="roof"><Roof paint={roofOf(owner.kind, owner.name).paint} {w} high={ROOF} /></span>
    <span class="floor"></span>
    <Lights seat={owner.seat} />
  </div>
</div>

<style>
  .skyline-annexe,
  [data-box] {
    position: absolute;
    bottom: 0;
    left: 0;
    pointer-events: none;
  }

  [data-box] {
    transform-origin: 0 100%;
  }

  .nothing {
    display: none;
  }

  .walls {
    background: var(--sky-wall);
  }

  /* The house, as long as it has not come up to the card yet. */
  .column {
    background: linear-gradient(90deg, var(--sky-wall) calc(100% - 4px), var(--sky-shade) 0);
  }

  .shade {
    background: var(--sky-shade);
  }

  .edge {
    background: var(--sky-cap);
  }

  .roof {
    position: absolute;
    right: 0;
    bottom: calc(100% - 3px);
    left: 0;
  }

  .floor {
    position: absolute;
    inset: 0;
    border-right: 4px solid var(--sky-shade);
    background: var(--sky-wall);
  }

  .mast {
    position: absolute;
    bottom: calc(100% + 8px);
    left: 50%;
    background:
      linear-gradient(var(--sky-lamp) 0 0) 0 0 / 100% 12px no-repeat,
      linear-gradient(var(--ink-soft) 0 0) 50% 0 / 4px 100% no-repeat;
    translate: -50% 0;
  }
</style>
