import { play } from '$design/motion';
import { clearOf, grow, travel, type Place } from '$design/morph';
import { bake, type Spring } from '$design/spring';
import type { PassageStage, PerchStage } from '../contract';
import { SIDE } from './stone';

const mix = (a: number, b: number, p: number) => a + (b - a) * p;

/** What cuts the contents off goes one way and its contents the other, so that they stay where they are. */
function cut({ ms, now }: Pick<PassageStage, 'ms' | 'now'>, el: HTMLElement, x: (t: number) => number, y: (t: number) => number): Animation {
  const frames = bake(ms, (t) => ({ transform: `translate(${x(t).toFixed(2)}px, ${y(t).toFixed(2)}px)` }));
  return play(el, frames, { duration: ms, fill: 'both' }, now);
}

const PLAY = '[data-morph=play]';
/** What has a long way to the right goes ahead: the buttons of the song before its name, and how full a battery is before the icons next to it. */
const AHEAD = `${PLAY}, [data-morph=next], [data-morph$=" level"]`;
const SEEK = '[data-part=seek]';
const ahead = (p: number) => p * (2 - p);

/** Where the right edge of something is in its row or on its card, whatever is moving at the moment. */
function rightOf(el: HTMLElement): number {
  let x = el.offsetLeft + el.offsetWidth;
  for (let up = el.offsetParent; up instanceof HTMLElement && !up.matches('[data-part=row], [data-part=card]'); up = up.offsetParent) x += up.offsetLeft;
  return x;
}
/** How far something may go ahead at most: not into the arch beside it. */
function limit({ from, to }: PassageStage['plan'], rest: HTMLElement, card: HTMLElement, dx: number): (p: number) => number {
  if (dx <= 0) return ahead;
  const [row, wall] = [from.w - rightOf(rest), to.w - SIDE - rightOf(card)];
  const least = Math.min(row, wall, 8);
  return (p) => Math.max(p, Math.min(ahead(p), (row - least + (wall - row + dx) * p) / dx));
}

/** Where something went ahead, there is room earlier than one would think. */
const ROOM = '[data-part=sleeve] *, [data-island=battery] *';
const EARLY = 0.85;
/** On the way back the deck comes down over what is only on the card. How long a word takes to go, and when the last one has. */
const LEAVE = { word: 40, least: 14, last: 100 } as const;
const REVEAL = 60;
/** What is only on the card and stands where the row was waits until that is gone. */
const AFTER_ROW = 35;
/** A name in the row that a figure comes down across. It waits until that is past. */
const UNDER = '[data-island=load] [data-fade]:not([data-fade=ground])';
/** What is in both is handed over from the card to the row, as soon as it is nearly there. */
const HAND_OVER = { delay: 170, duration: 80 } as const;

/** The keystone of the song rides on the end of the coloured stones, wherever that is at the moment. */
function ride({ plan: { from, to }, across, up, ms, now }: Omit<PassageStage, 'outer' | 'inner'>, seek: HTMLElement): Animation {
  const value = Number(getComputedStyle(seek.firstElementChild ?? seek).getPropertyValue('--v')) || 0;
  const x = (p: number) => SIDE * (p - 1) * (1 - 2 * value) + value * (to.w - from.w) * (p - 1);
  const frames = bake(ms, (t) => ({ transform: `translate(${x(across.at(t).position).toFixed(2)}px, ${(16 * (1 - up.at(t).position)).toFixed(2)}px)` }));
  return play(seek, frames, { duration: ms, fill: 'both' }, now);
}

/** Something that is only on the card: how high it goes, and when nothing crosses it any more. */
interface News {
  readonly el: HTMLElement;
  readonly ground: boolean;
  readonly top: number;
  /** It stands where the row is. */
  readonly low: boolean;
  readonly clear: number;
  readonly dx: number;
  readonly dy: number;
  /** The words and icons in it, each with its right edge. The first is where the whole begins. */
  readonly leaves: readonly { readonly el: Element; readonly right: number }[];
}
const known = new WeakMap<PassageStage['plan'], readonly News[]>();

/** Looked at once, while everything stands where it belongs. */
function newsOf({ plan, row, card }: Pick<PassageStage, 'plan' | 'row' | 'card'>): readonly News[] {
  const before = known.get(plan);
  if (before) return before;
  const placeOf = (el: Element, origin: DOMRect): Place => {
    const box = el.getBoundingClientRect();
    return { l: box.left - origin.left, b: origin.bottom - box.bottom, w: box.width, h: box.height };
  };
  const [from, to] = [row.getBoundingClientRect(), card.getBoundingClientRect()];
  const travels = plan.pairs.map((pair) => ({ a: placeOf(pair.rest, from), b: placeOf(pair.card, to) }));
  const range = document.createRange();
  const news = plan.reveals.map(({ el, dx, dy }): News => {
    const place = placeOf(el, to);
    const ground = el.dataset.fade === 'ground';
    const inner = ground ? [] : [...el.querySelectorAll('*')].filter((it) => it.closest('[data-fade], [data-morph]') === el && !it.closest('svg svg, svg > *') && (it.matches('svg') || !it.childElementCount));
    const leaves = (inner.length > 0 ? inner : [el]).map((it) => {
      range.selectNodeContents(it);
      // A line of text is as long as its words, however wide its box is.
      const words = !it.childElementCount && it.textContent?.trim() ? range.getBoundingClientRect().right : Infinity;
      return { el: it, right: Math.min(words, it.getBoundingClientRect().right) - to.left };
    });
    return { el, ground, top: place.b + place.h, low: place.b < plan.from.h, clear: ground ? 0 : clearOf(place, travels) * (el.matches(ROOM) ? EARLY : 1), dx, dy, leaves: leaves.toSorted((a, b) => a.right - b.right) };
  });
  known.set(plan, news);
  return news;
}

/** Nothing waits for the very last pixels. */
const NEARLY = 0.97;
const timeAt = (spring: Spring, p: number) => (spring.from >= p ? 0 : spring.timeAt(Math.min(NEARLY, p)));

/** Nothing on a card stands half outside of it. Every word waits until the wall has got past all of it, and is gone before it comes back. */
function reveal(stage: PassageStage): Animation[] {
  const { plan: { from, to }, up, across, ms, now, still } = stage;
  const closing = up.to === 0;
  const news = newsOf(stage);
  const seen = new Map(still ? [] : news.flatMap((it) => [it.el, ...it.leaves.map((leaf) => leaf.el)]).map((el) => [el, Number(getComputedStyle(el).opacity)] as const));
  const wall = to.w - SIDE;
  const wide = (right: number) => Math.min(1, (right + 2 - from.w) / Math.max(1, wall - from.w));
  const high = (top: number) => Math.min(1, (top + 2 - from.h) / Math.max(1, to.h - from.h));
  /** When a spring on its way back gets down to `p`. */
  const back = (spring: Spring, p: number) => (p <= 0 ? Infinity : spring.from <= p ? 0 : spring.timeAt(p));
  return news.flatMap(({ el, ground, top, low, clear, dx, dy, leaves }) => {
    const running = el.matches(SEEK) ? [] : travel(el, [dx, 0], [dy, 0], { ...stage, up: across });
    const fade = (it: Element, frames: Keyframe[], duration: number, delay = 0) => running.push(play(it, frames, { duration, delay, fill: 'both' }, now));
    const others = leaves.filter((leaf) => leaf.el !== el);
    if (closing) {
      if (ground) {
        fade(el, [{ opacity: seen.get(el) ?? 1 }, { opacity: 0 }], LEAVE.last);
        return running;
      }
      // It stays until the deck, the wall beside it or something on its way to the row gets there.
      const until = Math.min(LEAVE.last, back(up, high(top)), back(across, clear));
      const go = (it: Element, end: number) => {
        const duration = Math.max(LEAVE.least, Math.min(LEAVE.word, end));
        fade(it, [{ opacity: seen.get(it) ?? 1 }, { opacity: 0 }], duration, Math.max(0, end - duration));
      };
      const ends = leaves.map((leaf) => Math.min(until, back(across, wide(leaf.right))));
      go(el, others.length > 0 ? until : ends[0]!);
      for (const [i, leaf] of leaves.entries()) if (leaf.el !== el && ends[i]! < until) go(leaf.el, ends[i]!);
      return running;
    }
    const free = ground ? timeAt(up, 0.3) : Math.max(low ? AFTER_ROW : 0, timeAt(up, high(top)), timeAt(across, clear));
    const starts = (right: number) => (ground ? free : Math.max(free, timeAt(across, wide(right))));
    const first = Math.min(ms, starts(leaves[0]?.right ?? 0));
    fade(el, [{ opacity: seen.get(el) ?? 0 }, { opacity: 1 }], REVEAL, first);
    for (const leaf of others) {
      const at = Math.min(ms, starts(leaf.right));
      if (at > first + 4) fade(leaf.el, [{ opacity: still ? 0 : (seen.get(leaf.el) ?? 0) }, {}], REVEAL, at);
    }
    return running;
  });
}

function contents(stage: PassageStage): Animation[] {
  const { plan, up, across, ms, now, still } = stage;
  const goes = plan.pairs.filter(({ card }) => card.matches(AHEAD));
  const pairs = plan.pairs.map((pair) => (goes.includes(pair) ? { ...pair, dx: 0 } : pair));
  const closing = up.to === 0;
  const seen = (el: HTMLElement, rested: number) => (still ? rested : Number(getComputedStyle(el).opacity));
  const over = closing ? plan.pairs.map(({ rest, card }) => [rest, seen(rest, 1), card, seen(card, 1)] as const) : [];
  const own = plan.leaving.map((el) => [el, seen(el, closing ? 0 : 1)] as const);
  const limits = goes.map(({ rest, card, dx }) => limit(plan, rest, card, dx));
  const fade = (el: HTMLElement, from: number, to: number, timing: { delay?: number; duration: number }) =>
    play(el, [{ opacity: from }, { opacity: to }], { ...timing, fill: 'both' }, now);
  const aside = (el: HTMLElement, x: (p: number) => number) =>
    play(el, bake(ms, (t) => ({ translate: `${x(across.at(t).position).toFixed(2)}px 0px` })), { duration: ms, fill: 'both' }, now);
  return [
    ...reveal(stage),
    // Everything on it goes at the pace of the walls beside it, also up and down: the deck may be ahead, or behind.
    ...grow.contents({ ...stage, up: across, plan: { ...plan, pairs, leaving: [], reveals: [] } }),
    ...goes.flatMap(({ rest, card, dx }, i) => {
      const go = limits[i]!;
      return [aside(rest, (p) => dx * go(p)), aside(card, (p) => dx * (go(p) - 1))];
    }),
    // The button has no plate in the row. It comes under the mark instead of being there all at once.
    ...(closing || !still ? [] : pairs.filter(({ card }) => card.matches(PLAY)).map(({ card }) => fade(card, 0, 1, { duration: 70 }))),
    ...plan.reveals.filter(({ el }) => el.matches(SEEK)).map(({ el }) => ride(stage, el)),
    // What is only in the row makes room before anything new gets there, and is back as soon as there is room for it.
    ...own.map(([el, from]) => fade(el, from, closing ? 1 : 0, closing ? { delay: el.matches(UNDER) ? 230 : 120, duration: el.matches(UNDER) ? 60 : 90 } : { duration: 45 })),
    // The row's copy lies under the card's all the time, so that nothing gets paler in between.
    ...over.flatMap(([rest, from, card, on]) => [
      fade(rest, from, 1, { duration: 60 }),
      fade(card, on, 0, card.matches(PLAY) ? { ...HAND_OVER, delay: 60 } : HAND_OVER),
    ]),
  ];
}

/** The card of a widget: what is on it stays between its two high arches and under the deck. */
export function raise(stage: PassageStage): Animation[] {
  const { outer, inner, plan: { from, to }, up, across } = stage;
  const x = (t: number) => {
    const p = across.at(t).position;
    return mix(from.w, to.w - SIDE, p) - to.w;
  };
  const y = (t: number) => (to.h - from.h) * (1 - up.at(t).position);
  return [...contents(stage), cut(stage, outer, x, y), cut(stage, inner, (t) => -x(t), (t) => -y(t))];
}

/** The card of an app: its building carries it, with everything on it. See `Storey.svelte`. This only says how long. */
export const perched = ({ ground, ms, now }: PerchStage): Animation[] => [play(ground, [{ opacity: 1 }, { opacity: 1 }], { duration: ms }, now)];
