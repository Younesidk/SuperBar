import { NUB, playMorph, SLACK, travel } from '$design/morph';
import { play } from '$design/motion';
import { bake } from '$design/spring';
import type { Passage, PassageStage, PerchStage } from '../contract';

/**
 * The sides of a wave lean and its top is a long arch, so what is in it stays this far inside of them. In the row the
 * contents lie closer to the edge than in the card.
 */
const ASIDE = { row: 5.5, card: 24 } as const;
const BELOW = { row: 5.5, card: 14 } as const;
/** Halfway the shoulder of the wave is already wide, while the contents are still close to its edge. */
const SHOULDER = 4;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const mix = (row: number, card: number, progress: number) => row + (card - row) * progress;
const bulge = (progress: number) => SHOULDER * Math.sin(Math.PI * clamp(progress));
/** The room above a card belongs to what stands on its edge. Nothing of the card itself may show in it on the way. */
const roomAbove = (outer: HTMLElement) => Number.parseFloat(getComputedStyle(outer).paddingTop) || 0;

type Span = readonly [from: number, to: number];
/**
 * A thing of the row sets out straight for its place in the card. On this part of the way it goes over to the sheet:
 * upwards first, so that the name of a song is above the buttons before they slide under it.
 */
const ABOARD = { up: [0.25, 0.7], across: [0.45, 0.75] } as const satisfies Record<string, Span>;
/**
 * Until then nothing may cross on its way sideways: the buttons of a song keep ahead of its name, which grows towards
 * them, and the batteries, side by side in the row and one above the other in the card, first come apart upwards.
 */
function stride(el: HTMLElement): (progress: number) => number {
  if (el.dataset.morph === 'play' || el.dataset.morph === 'next') return (p) => p * (2 - p);
  if (el.closest('[data-island="battery"]')) return (p) => p ** 3;
  return (p) => p;
}
/** The sheet begins to show, and is all there. */
const SEEN: Span = [0.45, 0.88];
const within = (progress: number, [from, to]: Span) => {
  const v = clamp((progress - from) / (to - from));
  return v * v * (3 - 2 * v);
};

/** The wave on its way, seen from the lower left corner of the finished card. */
interface Water {
  readonly middle: (across: number) => number;
  readonly wide: (across: number) => number;
  readonly high: (up: number) => number;
  /** What lies below this is not part of it: other contents, or the waves in front. */
  readonly floor: number;
}

/** How far the wave is, and where that puts the sheet: `x` and `y` for its upper middle, and its size. */
interface Moment {
  readonly p: number;
  readonly q: number;
  readonly far: number;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/**
 * All that is in the card is one sheet. It comes up with the wave, always as large as the wave has room for, so nothing
 * is ever cut off and nothing on it crosses anything else. It depends only on how far the wave is, so turning round in
 * the middle does not make it jump.
 */
function sheetOf(water: Water, { plan: { to }, up, across, ms }: PassageStage): Moment[] {
  const [wide, high] = [to.w - 2 * ASIDE.card, to.h - BELOW.card - water.floor];
  return bake(ms, (t) => {
    const [p, q] = [across.at(t).position, up.at(t).position];
    const size = Math.max(0.01, Math.min((water.wide(p) - 2 * (ASIDE.card + bulge(p))) / wide, (water.high(q) - BELOW.card - water.floor) / high));
    return { p, q, far: Math.min(p, q), x: water.middle(p), y: to.h - water.high(q) + BELOW.card, size };
  });
}

/** From the point the sheet grows from to this one, measured while everything stood still. */
const places = new WeakMap<HTMLElement, { x: number; y: number }>();

function measure(el: HTMLElement, { card, plan: { to } }: PassageStage, text = false) {
  const [sheet, own] = [card.getBoundingClientRect(), el.getBoundingClientRect()];
  places.set(el, {
    x: own.left + (text ? 0 : own.width / 2) - sheet.left - to.w / 2,
    y: own.top + own.height / 2 - sheet.top - BELOW.card,
  });
}

/** What only the card has. An interrupted passage keeps its plan, and with it these. */
const news = new WeakMap<PassageStage['plan'], readonly HTMLElement[]>();

function newOf({ card, plan, still }: PassageStage): readonly HTMLElement[] {
  if (!still && news.has(plan)) return news.get(plan)!;
  // What clips its contents moves as a whole, or they would be cut off by it.
  const whole = (el: HTMLElement): HTMLElement => {
    let found = el;
    for (let up = el.parentElement; up && up !== card; up = up.parentElement) {
      if (getComputedStyle(up).overflowY !== 'visible' && !plan.pairs.some((pair) => up!.contains(pair.card))) found = up;
    }
    return found;
  };
  // A list that is still empty is filled while the card opens.
  const lists = [...card.querySelectorAll<HTMLElement>('ul')].filter((list) => list.childElementCount === 0);
  const found = [...new Set([...plan.reveals.map(({ el }) => whole(el)), ...lists])];
  news.set(plan, found);
  return found;
}

function rises(els: readonly HTMLElement[], sheet: readonly Moment[], stage: PassageStage): Animation[] {
  const { plan: { to }, ms, now, still } = stage;
  const frames = sheet.map(({ far, x, y, size }) => ({
    transform: `translate(${(x - to.w / 2).toFixed(2)}px, ${(y - BELOW.card).toFixed(2)}px) scale(${size.toFixed(4)})`,
    opacity: within(far, SEEN).toFixed(3),
  }));
  if (still) {
    // They all turn around the same point, wherever they are.
    const own = els.map((el) => (measure(el, stage), [el, places.get(el)!, el.getBoundingClientRect()] as const));
    for (const [el, { x, y }, { width, height }] of own) el.style.transformOrigin = `${(width / 2 - x).toFixed(1)}px ${(height / 2 - y).toFixed(1)}px`;
  }
  return els.map((el) => play(el, frames, { duration: ms, fill: 'both' }, now));
}

/** What is in the row and in the card. Both copies are always in the same place, and the engine fades one into the other. */
function travels(sheet: readonly Moment[], stage: PassageStage): Animation[] {
  const { plan, ms, now, still } = stage;
  // The engine lines up words on their left edge, and anything else on its middle.
  const words = (el: HTMLElement) => el.childElementCount === 0 && el.textContent?.trim() !== '';
  if (still) for (const { rest, card } of plan.pairs) measure(card, stage, words(rest) && words(card));
  const swapped = playMorph({ ...stage, plan: { ...plan, reveals: [], pairs: plan.pairs.map((pair) => ({ ...pair, dx: 0, dy: 0, scale: 1, scaleY: 1 })) } });
  const moved = plan.pairs.flatMap(({ rest, card, dx, dy, scale, scaleY }) => {
    const { x, y } = places.get(card)!;
    const [left, top] = [plan.to.w / 2 + x, BELOW.card + y];
    const gone = stride(card);
    const frames = sheet.map((at) => {
      const [aboard, along] = [within(at.far, ABOARD.up), within(at.far, ABOARD.across)];
      const to = { x: at.x + x * at.size - left, y: at.y + y * at.size - top };
      return {
        x: mix(dx * (gone(at.p) - 1), to.x, along),
        y: mix(dy * (1 - at.q), to.y, aboard),
        wide: mix(mix(1 / scale, 1, at.q), at.size, aboard),
        high: mix(mix(1 / scaleY, 1, at.q), at.size, aboard),
      };
    });
    const goes = (el: HTMLElement, [ax, ay]: readonly [number, number], [sx, sy]: readonly [number, number]) =>
      play(el, frames.map((f) => ({ translate: `${(f.x + ax).toFixed(2)}px ${(f.y + ay).toFixed(2)}px`, scale: `${(f.wide * sx).toFixed(4)} ${(f.high * sy).toFixed(4)}` })), { duration: ms, fill: 'both' }, now);
    return [goes(rest, [dx, -dy], [scale, scaleY]), goes(card, [0, 0], [1, 1])];
  });
  return [...swapped, ...moved];
}

export const passage: Passage = {
  play(stage) {
    const { outer, inner, plan: { from, to }, up, across, ms, now } = stage;
    const room = roomAbove(outer);
    const x = (p: number) => (to.w - from.w) * (1 - p) + SLACK + mix(ASIDE.row, ASIDE.card, p) + bulge(p);
    const y = (p: number) => (to.h - from.h) * (1 - p) + room + mix(BELOW.row, BELOW.card, p);
    // The inner box goes back by exactly what the outer one goes, or the contents would tremble.
    const cut = (el: HTMLElement, way: 1 | -1) =>
      play(el, bake(ms, (t) => ({ transform: `translate(${(-way * x(across.at(t).position)).toFixed(2)}px, ${(way * y(up.at(t).position)).toFixed(2)}px)` })), { duration: ms, fill: 'both' }, now);
    const wide = (p: number) => mix(from.w, to.w, p);
    const water: Water = { wide, middle: (p) => wide(p) / 2, high: (q) => mix(from.h, to.h, q), floor: BELOW.row };
    const sheet = sheetOf(water, stage);
    return [...travels(sheet, stage), ...rises(newOf(stage), sheet, stage), cut(outer, 1), cut(inner, -1)];
  },
  /** The card of an app is all new, so it comes up as a whole. */
  perched(stage: PerchStage) {
    const { ground, card, perch, plan: { to } } = stage;
    const left = perch.anchor.x - perch.x;
    const wide = (p: number) => mix(perch.anchor.w, to.w, p);
    // A long list goes on behind the waves.
    const list = card.querySelector('.over > .more');
    const floor = Number.parseFloat(getComputedStyle(card).paddingBottom) + (list ? Number.parseFloat(getComputedStyle(list).marginBottom) : 0);
    const water: Water = { wide, middle: (p) => mix(left, 0, p) + wide(p) / 2, high: (q) => to.h * q, floor };
    return [...rises([card], sheetOf(water, stage), stage), ...travel(ground, [left, 0], [NUB, 0], stage)];
  },
};
