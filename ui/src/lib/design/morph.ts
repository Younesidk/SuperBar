import type { PerchStage } from '../../themes/contract';
import type { Size } from './layout';
import { play } from './motion';
import type { Spring } from './spring';

/**
 * Rearranges an island's contents while its slab changes size.
 *
 * Every visible leaf in the compact row and in the card carries one of two attributes:
 *
 * - `data-morph="art"`: the same thing on both sides (cover, title, time). The two copies travel
 *   together and look like one element that moves and grows.
 *   Add `data-stretch` to a plain area of colour: it takes the other one's exact shape instead of keeping its own.
 * - `data-fade`: exists on one side only. In the card it appears as the slab reaches it, in the row
 *   it steps aside at once. `data-fade="ground"` for a plain area of colour, which others may cross on their way.
 */

export interface Place {
  /** From the island's bottom-left corner, y up. */
  readonly l: number;
  readonly b: number;
  readonly w: number;
  readonly h: number;
}

interface Pair {
  readonly rest: HTMLElement;
  readonly card: HTMLElement;
  /** From the row's copy to the card's copy: distance between anchors, and how much larger. */
  readonly dx: number;
  readonly dy: number;
  readonly scale: number;
  readonly scaleY: number;
}

interface Reveal {
  readonly el: HTMLElement;
  /** Progress of the slab, 0 to 1, at which this element starts to appear. */
  readonly after: number;
  /** Where it comes from, relative to its place. */
  readonly dx: number;
  readonly dy: number;
}

export interface MorphPlan {
  readonly pairs: readonly Pair[];
  readonly leaving: readonly HTMLElement[];
  readonly reveals: readonly Reveal[];
  readonly from: Size;
  readonly to: Size;
}

/** What a narrow screen hides has no place to travel from or to. */
const all = (root: HTMLElement, selector: string) =>
  [...root.querySelectorAll<HTMLElement>(selector)].filter((el) => el.checkVisibility());
const round = (v: number) => Number(v.toFixed(4));

/** Nothing new appears before this much of the way, however free its place is. */
const CLEAR = 0.3;
/** Everything has started to appear by here. */
const LATEST = 0.95;

const overlap = (a: Place, b: Place) => a.l < b.l + b.w && b.l < a.l + a.w && a.b < b.b + b.h && b.b < a.b + a.h;

/** The progress after which none of the travelling elements crosses `place` any more. */
export function clearOf(place: Place, travels: readonly { readonly a: Place; readonly b: Place }[]): number {
  let clear = 0;
  for (const { a, b } of travels) {
    // It comes to rest on top of this one, like a glyph on its plate. That is the design.
    if (overlap(b, place)) continue;
    for (let p = 1; p > clear; p -= 0.05) {
      const mix = (key: keyof Place) => a[key] + (b[key] - a[key]) * p;
      if (overlap({ l: mix('l'), b: mix('b'), w: mix('w'), h: mix('h') }, place)) {
        clear = p;
        break;
      }
    }
  }
  return clear;
}

function placeOf(el: HTMLElement, origin: DOMRect): Place {
  const r = el.getBoundingClientRect();
  return { l: r.left - origin.left, b: origin.bottom - r.bottom, w: r.width, h: r.height };
}

/** Text lines up on its left edge and scales with its font; anything else on its centre. */
const isText = (el: HTMLElement) => el.childElementCount === 0 && (el.textContent ?? '').trim() !== '';

/**
 * Reads both layouts once. Call it while neither layer is animating.
 * `cutOff`: contents are cut off exactly at the slab, so they may begin to appear before they are fully on it.
 */
export function planMorph(rest: HTMLElement, card: HTMLElement, from: Size, to: Size, cutOff = true): MorphPlan {
  const share = cutOff ? 0.3 : 0.7;
  const restBox = rest.getBoundingClientRect();
  const cardBox = card.getBoundingClientRect();
  const partners = new Map(all(card, '[data-morph]').map((el) => [el.dataset.morph!, el]));

  const pairs: Pair[] = [];
  const travels: { a: Place; b: Place }[] = [];
  const leaving = all(rest, '[data-fade]');
  for (const el of all(rest, '[data-morph]')) {
    const partner = partners.get(el.dataset.morph!);
    if (!partner) {
      leaving.push(el);
      continue;
    }
    partners.delete(el.dataset.morph!);
    const a = placeOf(el, restBox);
    const b = placeOf(partner, cardBox);
    travels.push({ a, b });
    const text = isText(el) && isText(partner);
    const size = (node: HTMLElement) => Number.parseFloat(getComputedStyle(node).fontSize);
    const scale = text ? size(partner) / size(el) : b.w / Math.max(1, a.w);
    const anchor = (p: Place) => (text ? p.l : p.l + p.w / 2);
    pairs.push({
      rest: el,
      card: partner,
      dx: anchor(b) - anchor(a),
      dy: b.b + b.h / 2 - (a.b + a.h / 2),
      scale,
      scaleY: el.dataset.stretch === undefined ? scale : b.h / Math.max(1, a.h),
    });
  }

  const reveals = [...all(card, '[data-fade]'), ...partners.values()].map((el): Reveal => {
    const p = placeOf(el, cardBox);
    // Contents are cut off at the slab, so an element may begin as soon as the slab has reached a good part of it.
    // What lies lower comes first: the card fills from the bottom up.
    const reach = (edge: number, start: number, end: number) => (end <= start ? 0 : (edge - start) / (end - start));
    const tall = reach(p.b + p.h * share, from.h, to.h);
    const wide = reach(p.l + p.w * share, from.w, to.w);
    return {
      el,
      after: Math.min(LATEST, Math.max(CLEAR, tall, wide, el.dataset.fade === 'ground' ? 0 : clearOf(p, travels))),
      dx: -Math.min(24, (p.l + p.w / 2) * 0.05),
      dy: Math.min(28, 6 + p.b * 0.05),
    };
  });
  return { pairs, leaving, reveals, from, to };
}

/** Milliseconds. Short, because the movement tells the story and the fades only tidy up. */
const LEAVE = 70;
const REVEAL = 90;
const HANDOVER = 80;

const opacityOf = (el: HTMLElement) => Number(getComputedStyle(el).opacity);

/** The two springs of one opening or closing, and what they drive. */
export interface Stage {
  readonly outer: HTMLElement;
  readonly inner: HTMLElement;
  readonly plan: MorphPlan;
  /** From 0, the row, to 1, the card: upwards, and sideways. Most themes use the same spring for both. */
  readonly up: Spring;
  readonly across: Spring;
  readonly ms: number;
  readonly now: number;
  /** No other morph is under way: everything starts from its place at rest instead of from how it looks now. */
  readonly still: boolean;
}

type Springs = Pick<Stage, 'up' | 'across' | 'ms' | 'now'>;
/** A value for the row and one for the card. In between it follows its spring. */
export type Ends = readonly [row: number, card: number];

const between = ([a, b]: Ends, p: number) => round(a + (b - a) * p);
const alike = ({ up, across }: Springs) =>
  up === across ||
  (up.from === across.from && up.velocity === across.velocity && up.spec.period === across.spec.period && up.spec.ratio === across.spec.ratio);

/** Moves something, and scales it if asked to: `x` with the spring that goes across, the rest with the one that goes up. */
export function travel(el: HTMLElement, x: Ends, y: Ends, stage: Springs, scale?: { readonly x: Ends; readonly y: Ends }): Animation[] {
  const { up, across, ms, now } = stage;
  const grown = (p: number) => (scale ? ` scale(${between(scale.x, p)}, ${between(scale.y, p)})` : '');
  const timing = (spring: Spring) => ({ duration: ms, easing: spring.easing(ms), fill: 'both' as const });
  if (alike(stage)) {
    // One straight line, so one easing drives all of it.
    const frames = [up.from, up.to].map((p) => ({ transform: `translate(${between(x, p)}px, ${between(y, p)}px)${grown(p)}` }));
    return [play(el, frames, timing(up), now)];
  }
  return [
    play(el, [across.from, across.to].map((p) => ({ translate: `${between(x, p)}px 0px` })), timing(across), now),
    play(el, [up.from, up.to].map((p) => ({ transform: `translate(0px, ${between(y, p)}px)${grown(p)}` })), timing(up), now),
  ];
}

/** The contents travel between their places in the row and in the card. */
export function playMorph({ plan, up, across, ms, now, still }: Omit<Stage, 'outer' | 'inner'>): Animation[] {
  const opening = up.to === 1;
  const springs = { up, across, ms, now };
  const running: Animation[] = [];
  const fill = 'both' as const;

  // Read every opacity before starting anything: animations from an interrupted morph still count.
  const seen = new Map<HTMLElement, number>();
  for (const { rest, card } of plan.pairs) seen.set(rest, opacityOf(rest)).set(card, opacityOf(card));
  for (const el of plan.leaving) seen.set(el, opacityOf(el));
  for (const { el } of plan.reveals) seen.set(el, opacityOf(el));
  const start = (el: HTMLElement, rested: number) => (still ? rested : seen.get(el)!);

  const fade = (el: HTMLElement, from: number, to: number, delay: number, duration: number) =>
    running.push(play(el, [{ opacity: from }, { opacity: to }], { duration, delay, fill }, now));

  for (const { rest, card, dx, dy, scale, scaleY } of plan.pairs) {
    const origin = isText(card) && isText(rest) ? '0 50%' : '50% 50%';
    rest.style.transformOrigin = origin;
    card.style.transformOrigin = origin;
    running.push(
      ...travel(rest, [0, dx], [0, -dy], springs, { x: [1, scale], y: [1, scaleY] }),
      ...travel(card, [-dx, 0], [dy, 0], springs, { x: [1 / scale, 1], y: [1 / scaleY, 1] }),
    );
    // The card's copy sits on top and is there from the first frame, so nothing dips.
    if (opening) {
      fade(card, start(card, 1), 1, 0, HANDOVER);
      fade(rest, start(rest, 1), 0, 0, HANDOVER);
    } else {
      fade(card, start(card, 1), 0, Math.max(0, ms - HANDOVER * 1.5), HANDOVER);
      fade(rest, start(rest, 0), 1, Math.max(0, ms - HANDOVER * 2), HANDOVER);
    }
  }

  for (const el of plan.leaving) {
    if (opening) fade(el, start(el, 1), 0, 0, LEAVE);
    else fade(el, start(el, 0), 1, ms * 0.45, REVEAL);
  }

  /** When the surface has come this far in both directions. */
  const reached = (p: number) => Math.max(...[up, across].map((spring) => (spring.from >= p ? 0 : spring.timeAt(p))));
  for (const { el, after, dx, dy } of plan.reveals) {
    if (opening) {
      const at = reached(after);
      fade(el, start(el, 0), 1, Number.isFinite(at) ? at : 0, REVEAL);
    } else {
      fade(el, start(el, 1), 0, 0, LEAVE);
    }
    running.push(...travel(el, [dx, 0], [dy, 0], springs));
  }
  return running;
}

/** For contents that have changed on an open card: what would stand outside of the surface comes when it has grown that far. */
export function playReach(card: HTMLElement, from: Size, to: Size, spring: Spring, now: number): Animation[] {
  const box = card.getBoundingClientRect();
  const beyond = (edge: number, start: number, end: number) => (edge <= start ? 0 : (edge - start) / Math.max(1, end - start));
  return all(card, '[data-morph], [data-fade]').flatMap((el) => {
    const p = placeOf(el, box);
    const after = Math.max(beyond(p.b + p.h * 0.95, from.h, to.h), beyond(p.l + p.w * 0.9, from.w, to.w));
    if (after <= 0) return [];
    const delay = spring.timeAt(Math.min(LATEST, after));
    return [play(el, [{ opacity: 0 }, { opacity: 1 }], { duration: REVEAL, delay, fill: 'backwards' }, now)];
  });
}

/** For a card that grows to both sides: how far its edges have to go, and a third box that cuts it off on the left. */
export interface Sides {
  readonly cutter: HTMLElement;
  readonly left: number;
  readonly right: number;
}

/** How much larger than the card the boxes around it are, so that the overshoot has something to show. */
export const SLACK = 8;

/**
 * Cuts the card off at the surface using opposite translations: the outer box carries its top and right edges to the
 * surface's, the inner box moves back by the same amount. No clip-path, no repaint.
 */
export function playClip(stage: Omit<Stage, 'still'>, sides?: Sides): Animation[] {
  const { outer, inner, plan } = stage;
  const { from, to } = plan;
  if (!sides) {
    const [x, y] = [to.w - from.w, to.h - from.h];
    return [...travel(outer, [-x, 0], [y, 0], stage), ...travel(inner, [x, 0], [-y, 0], stage)];
  }
  return [
    ...travel(sides.cutter, [sides.left, 0], [0, 0], stage),
    ...travel(outer, [-sides.right - sides.left, 0], [to.h, 0], stage),
    ...travel(inner, [sides.right, 0], [-to.h, 0], stage),
  ];
}

/** The lowest a card can be that is still inside the app it comes from. */
export const NUB = 24;

/** How a card opens unless the theme has its own way: the row grows into it. */
export const grow = {
  contents: playMorph,
  play: (stage: Stage): Animation[] => [...playMorph(stage), ...playClip(stage)],
  /** One that stands on an app comes up out of it, and grows from there to both sides. */
  stand({ ground, cutter, perch, ...stage }: PerchStage): Animation[] {
    const left = perch.anchor.x - perch.x;
    const right = perch.w - left - perch.anchor.w;
    return [...playMorph(stage), ...playClip(stage, { cutter, left, right }), ...travel(ground, [left, 0], [NUB, 0], stage)];
  },
};
