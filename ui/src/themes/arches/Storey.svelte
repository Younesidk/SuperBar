<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { clock, play, reducedMotion, Track } from '$design/motion';
  import { NUB } from '$design/morph';
  import { acrossOf, bake, upOf, type SpringSpec } from '$design/spring';
  import type { SurfaceApi, SurfaceProps } from '../contract';
  import { decksOf, placed } from './deck';
  import { Moving, type Course, type Stones } from './moving';
  import { arcadeOf, CORBEL, corbelPath, CORNICE, DECK, EDGE, END, footAt, LAP, LEG, LINES, STOREY, upperPath, type Span } from './stone';

  /**
   * What stands on the deck about one app: a wall on a row of smaller arches, whose piers stand on the ones below. The
   * arches come up first, and out of them the wall, with everything that is on it. On the way back it goes down there.
   */
  const { dock, open }: SurfaceProps = $props();

  const decks = $derived(decksOf(dock));
  const perch = $derived(dock.perch);
  /** The widest the card has been, and from where to where it goes on its way to another app. The arches there stay where they are. */
  let wide = $state(0);
  let way = $state<Span | null>(null);
  const stands = $derived(perch ? arcadeOf(perch.x, perch.w) : { from: 0, to: 0 });
  const span = $derived({ from: Math.min(stands.from, way?.from ?? Infinity), to: Math.max(stands.to, way?.to ?? -Infinity) });
  const arches = $derived(perch ? upperPath(span, perch.anchor.x) : '');
  /** Where there is no deck below, the piers go down to the ground. */
  const posts = $derived(
    LINES.filter((line) => line >= stands.from && line <= stands.to && footAt(line, decks) === 0)
      .map((line) => `M${Math.max(perch!.x, line - LEG)} 0V${-DECK}H${Math.min(perch!.x + perch!.w, line + LEG)}V0Z`)
      .join(''),
  );

  let root: HTMLElement;
  let drawing: HTMLElement;
  const HIGH = STOREY + 2;
  const moving = new Moving(['l', 'r', 'a', 'b', 'h'], ['h'], false);

  type Values = Record<'l' | 'r' | 'a' | 'b' | 'h', number>;
  /** `l` and `r` are the ends of the wall, `a` and `b` the lines of its first and its last pier. */
  const plan = ({ l, r, a, b, h }: Values): Stones => {
    const lift = Math.max(0, Math.min(STOREY, h));
    const high = Math.max(0, h);
    const top = DECK + high;
    const leg = { b: DECK - 1, w: LEG + 0.5, h: lift > 0 ? lift + 1 : 0 };
    const corbel = { b: DECK - 1, h: (CORBEL.h * lift) / STOREY };
    const [w, end] = [Math.max(0, r - l), Math.min(END.h, high)];
    return {
      posts: { box: { l: 0, b: 0, w: wide, h: (DECK * lift) / STOREY }, size: { w: wide, h: DECK } },
      // Two boxes inside of each other cut the row of arches off at both sides, and leave it where it is.
      'cut l': { box: { l: a, b: 0, w: wide, h: DECK + HIGH }, size: { w: wide, h: DECK + HIGH } },
      'cut r': { box: { l: b - a - wide, b: 0, w: wide, h: DECK + HIGH }, size: { w: wide, h: DECK + HIGH } },
      row: { box: { l: wide - b, b: DECK - 1, w: wide, h: (HIGH * lift) / STOREY }, size: { w: wide, h: HIGH } },
      'leg l': { box: { l: a, ...leg } },
      'leg r': { box: { l: b - LEG - 0.5, ...leg } },
      'corbel l': { box: { l, w: Math.max(0, a - l), ...corbel }, size: { w: Math.max(1, out.l), h: CORBEL.h } },
      'corbel r': { box: { l: b, w: Math.max(0, r - b), ...corbel }, size: { w: Math.max(1, out.r), h: CORBEL.h } },
      wall: { box: { l, b: DECK + STOREY - 1, w, h: Math.max(0, high - STOREY) } },
      'end l': { box: { l: l - END.w, b: top - end, w: END.w, h: end }, size: END },
      'end r': { box: { l: r, b: top - end, w: END.w, h: end }, size: END },
      edge: { box: { l, b: top - EDGE, w, h: high > 0 ? EDGE : 0 } },
    };
  };
  /** How far the wall hangs out on both sides. */
  const outOf = (x: number, w: number, { from, to }: Span) => ({ l: from - x, r: x + w - to });
  let out = $state.raw({ l: 0, r: 0 });

  /** The dock says where the card would stand on a plain row. Here it is moved to where its piers can stand. */
  function place() {
    if (!dock.perch) return null;
    const to = placed(dock, dock.perch);
    if (to.x !== dock.perch.x || to.y !== dock.perch.y) dock.perch = to;
    return to;
  }

  /** Down here it is out of sight. It does not stop where the deck is, or the last bit of it would take the longest. */
  const SUNK = -30;
  let size = { w: 0, h: 0 };
  let full = { w: 0, h: 0 };
  /** Where everything goes for a card of this size. */
  function standing(w: number) {
    const at = place();
    const x = at?.x ?? 0;
    const arcade = arcadeOf(x, w);
    wide = Math.max(wide, w);
    out = outOf(x, w, arcade);
    return { l: 0, r: w, a: out.l, b: w - out.r };
  }
  /** It has nobody to push aside, so it is quicker than the widgets. */
  const lighter = (spec: SpringSpec): SpringSpec => ({ ...spec, period: spec.period * 0.82 });
  const highOf = (h: number) => STOREY + h + EDGE;

  onMount(() => {
    moving.wear(new Map([...root.querySelectorAll<HTMLElement>('[data-stone]')].map((el) => [el.dataset.stone!, el])), plan);
  });

  export const set: SurfaceApi['set'] = (to) => {
    const closed = to.h <= NUB;
    size = to;
    if (!closed) full = to;
    wide = 0;
    moving.set({ ...standing(closed ? (dock.perch?.w ?? to.w) : to.w), h: closed ? 0 : highOf(to.h) });
  };
  export const target: SurfaceApi['target'] = () => size;
  export const morph: SurfaceApi['morph'] = (to, pace, now = clock()) => {
    const closing = to.h <= NUB;
    const walks = !closing && size.h > NUB;
    size = to;
    if (!closing) full = to;
    const [across, up] = [lighter(acrossOf(pace)), lighter(upOf(pace))];
    const { l, r, a, b } = standing(closing ? full.w : to.w);
    const course = moving.to({ l: [l, across], r: [r, across], a: [a, across], b: [b, across], h: [closing ? SUNK : highOf(to.h), up] }, now);
    carry(course);
    if (walks) queueMicrotask(unwait);
    return [];
  };

  // ---- what is on the card goes up and down with its wall ----
  const boxes = () => {
    const box = root.closest<HTMLElement>('.perch');
    const cutter = box?.parentElement?.querySelector<HTMLElement>(':scope > .cutter');
    return { box, cutter, outer: cutter?.firstElementChild as HTMLElement | undefined };
  };
  let carried: Animation[] = [];
  function carry({ ms, now, at }: Course<keyof Values>) {
    const { outer } = boxes();
    const card = outer?.querySelector<HTMLElement>('[data-part=card]');
    if (!outer || !card) return;
    const closing = size.h <= NUB;
    const steps = bake(ms, (t) => at(t)).map(({ h, r }) => ({ down: Math.max(0, highOf(full.h) - h), edge: r }));
    /** The first moment from which something is true. */
    const when = (is: (step: (typeof steps)[number]) => boolean) => {
      const i = steps.findIndex(is);
      return i < 0 ? ms : (i / Math.max(1, steps.length - 1)) * ms;
    };
    const words = wordsOn(card).map((it) => ({ ...it, seen: carried.length > 0 ? Number(getComputedStyle(it.el).opacity) : closing ? 1 : 0 }));
    for (const animation of carried) animation.cancel();
    carried = [play(outer, steps.map(({ down }) => ({ transform: `translateY(${down.toFixed(2)}px)` })), { duration: ms, fill: closing ? 'both' : 'none' }, now)];
    // No word comes out of the arches in halves, and none stands where the wall has not got to yet.
    for (const { el, foot, right, seen } of words) {
      if (closing) {
        const end = when(({ down }) => down > foot);
        const duration = Math.max(14, Math.min(30, end));
        carried.push(play(el, [{ opacity: seen }, { opacity: 0 }], { duration, delay: Math.max(0, end - duration), fill: 'both' }, now));
        continue;
      }
      const start = when(({ down, edge }) => down <= foot + SILL && edge >= right - 1);
      if (start > 0 || seen < 1) carried.push(play(el, [{ opacity: start > 0 ? 0 : seen }, {}], { duration: 35, delay: start, fill: 'backwards' }, now));
    }
  }

  /** So much plain wall is left under a card, above its arches. */
  const SILL = 5;

  /** Every word and icon on a card, how far its foot is from the lower edge of it, and its right end. */
  function wordsOn(card: HTMLElement) {
    const from = card.getBoundingClientRect();
    const range = document.createRange();
    return [...card.querySelectorAll<HTMLElement>('[data-morph], [data-fade]')]
      .flatMap((el) => (el.matches('li') ? [...el.querySelectorAll<HTMLElement>('.title, .frame > *')] : [el]))
      .filter((el) => el.checkVisibility())
      .map((el) => {
        // A line of a menu is as long as its words, however wide it is.
        range.selectNodeContents(el);
        const box = (el.childNodes.length > 0 ? range : el).getBoundingClientRect();
        return { el, foot: from.bottom - box.bottom, right: box.right - from.left };
      });
  }

  /** The card has gone to another app. The dock lets what is new on it wait for the wall in its own way. Here it comes up with it. */
  function unwait() {
    const card = boxes().outer?.querySelector<HTMLElement>('[data-part=card]');
    for (const animation of card?.getAnimations({ subtree: true }) ?? [])
      if (!carried.includes(animation) && animation.effect?.getTiming().fill === 'backwards') animation.cancel();
  }

  // Another app's card in the same place: it walks over there. The dock's own movement goes to where it is not going to be.
  const walk = new Track(0);
  let steps: Animation[] = [];
  let was = false;
  $effect(() => {
    void dock.perch;
    void decks;
    const now = open;
    untrack(() => {
      const to = place();
      if (!to) return;
      if (!now || !was || reducedMotion()) {
        was = now;
        way = null;
        return walk.set(to.x);
      }
      const { box, cutter } = boxes();
      const card = [box, cutter].filter((el) => !!el);
      for (const animation of card.flatMap((el) => el.getAnimations()))
        if (!steps.includes(animation) && animation.effect instanceof KeyframeEffect && animation.effect.getKeyframes().some((frame) => 'translate' in frame)) animation.cancel();
      if (to.x === walk.target) return;
      const time = clock();
      const { position } = walk.at(time);
      const passes = arcadeOf(position, wide);
      way = { from: Math.min(passes.from, way?.from ?? Infinity), to: Math.max(passes.to, way?.to ?? -Infinity) };
      const spring = walk.to(to.x, lighter(dock.theme.motion.slide), time);
      const ms = spring.settle(0.2);
      const go = (el: Element, ahead: number) =>
        play(el, bake(ms, (t) => ({ translate: `${(ahead * (spring.at(t).position - to.x)).toFixed(2)}px 0px` })), { duration: ms }, time);
      for (const step of steps) step.cancel();
      steps = [...card.map((el) => go(el, 1)), go(drawing, -1)];
    });
  });
</script>

<div class="arches-storey" bind:this={root} aria-hidden="true">
  <b data-stone="posts"><svg viewBox="{perch?.x ?? 0} {-DECK} {wide} {DECK}"><path d={posts} /></svg></b>
  <div data-stone="cut l" class="cut"><div data-stone="cut r" class="cut"><div data-stone="row">
    <div bind:this={drawing}><svg width={wide} height={HIGH} viewBox="{perch?.x ?? 0} {1 - DECK - HIGH} {wide} {HIGH}"><path d={arches} /></svg></div>
  </div></div></div>
  <i data-stone="leg l"></i>
  <i data-stone="leg r"></i>
  <b data-stone="corbel l" class="flip"><svg viewBox="0 {1 - DECK - CORBEL.h} {Math.max(1, out.l)} {CORBEL.h}"><path d={corbelPath(out.l)} /></svg></b>
  <b data-stone="corbel r"><svg viewBox="0 {1 - DECK - CORBEL.h} {Math.max(1, out.r)} {CORBEL.h}"><path d={corbelPath(out.r)} /></svg></b>
  {#each ['l', 'r'] as side (side)}
    <b data-stone="end {side}" class={{ flip: side === 'l' }}><svg viewBox="0 {-END.h} {END.w} {END.h}">
      <path d={CORNICE} />
      <path class="arches-edge" d="M{-LAP} {-END.h}H{END.w}V{EDGE - END.h}H{-LAP}Z" />
    </svg></b>
  {/each}
  <i data-stone="wall"></i>
  <i data-stone="edge" class="arches-edge"></i>
</div>

<style>
  .arches-storey {
    position: absolute;
    /* From where the card stands down to the ground. */
    bottom: -109px;
    left: 0;
    pointer-events: none;
  }

  [data-stone] {
    display: block;
    position: absolute;
    overflow: visible;
    transform-origin: 0 100%;
  }

  .cut {
    overflow: clip;
  }

  svg {
    display: block;
    overflow: visible;
  }

  i {
    background: var(--surface);
  }

  path {
    fill: var(--surface);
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
</style>
