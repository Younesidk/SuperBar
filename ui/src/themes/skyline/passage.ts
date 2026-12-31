import { travel, type Ends, type MorphPlan } from '$design/morph';
import { play } from '$design/motion';
import { bake, type Spring } from '$design/spring';
import type { PassageStage, PerchStage } from '../contract';
import { half, RISE, risen } from './buildings';
import { CARRY, SHADE } from './city';

/**
 * Construction: what is on a card is fixed to the building. It comes up out of the ground with the walls, top floor
 * first. What the walls already enclose is there at once, and the rest waits until they have passed it.
 */

/**
 * What is the same thing on the card, only larger, grows on its way there. Small signs and figures do not: they would
 * fly across the floors that are coming up. Theirs are on those floors already.
 */
const GROWS = new Set(['art', 'title', 'artist', 'play', 'next', 'glyph', 'leaf', 'hours', 'date']);
const grows = (pair: MorphPlan['pairs'][number]) => GROWS.has(pair.card.dataset.morph!);

/** What is on the clock tower. Everything else goes up with the walls. */
const TOWER = new Set(['leaf', 'hours', 'date']);
/** A bare glyph in the row that stands on a plate on the card: the plate is there while there is room for it. */
const PLATED = new Set(['play']);
/** The last button has the words on one side and the wall on the other, so it goes a little with both. */
const LAST = 'next';
const LEAN = 0.25;
const HANDOVER = 70;
const none: Ends = [0, 0];
const opacityOf = (el: HTMLElement) => Number(getComputedStyle(el).opacity);
const isText = (el: HTMLElement) => el.childElementCount === 0 && (el.textContent ?? '').trim() !== '';

interface Box {
  readonly l: number;
  readonly t: number;
  readonly r: number;
  readonly b: number;
}
const boxOf = (el: HTMLElement, origin: DOMRect): Box => {
  const { left, top, right, bottom } = el.getBoundingClientRect();
  return { l: left - origin.left, t: top - origin.bottom, r: right - origin.left, b: bottom - origin.bottom };
};
const clearances = new WeakMap<MorphPlan, readonly number[]>();
/**
 * From which part of the way on nothing that travels from the row to the card crosses this one any more, for everything
 * that comes up with the walls. Looked at once, while all of it stands still.
 */
function clearance({ plan, row, card }: PassageStage, deep: number): readonly number[] {
  const known = clearances.get(plan);
  if (known) return known;
  const [from, to] = [row.getBoundingClientRect(), card.getBoundingClientRect()];
  const ways = plan.pairs.filter((pair) => grows(pair) && pair.card.dataset.morph !== 'leaf').map((pair) => ({ a: boxOf(pair.rest, from), b: boxOf(pair.card, to) }));
  const found = plan.reveals.map(({ el }) => {
    if (el.dataset.fade === 'ground') return 0;
    const at = boxOf(el, to);
    let clear = 0;
    for (const { a, b } of ways) {
      const over = (p: number) => {
        const mix = (key: keyof Box) => a[key] + (b[key] - a[key]) * p;
        const low = deep * (1 - p);
        return mix('l') < at.r && at.l < mix('r') && mix('t') < at.b + low && at.t + low < mix('b');
      };
      // It belongs on top of this one, like a glyph on its plate.
      if (over(1)) continue;
      for (let p = 0.95; p > clear; p -= 0.05) if (over(p)) clear = p;
    }
    return clear;
  });
  clearances.set(plan, found);
  return found;
}

/** Everything is there when the walls are this far, however little of it still sticks out. */
const LATEST = 0.94;
const later = (spring: Spring, p: number) => {
  const t = (spring.from - p) * (spring.to - p) >= 0 ? 0 : spring.timeAt(p);
  return Number.isFinite(t) ? t : 0;
};
/** Words begin so much before the walls have room for all of them, in ms: the walls cut off their ends while they are still faint. */
const EARLY = 70;
/** Letters are never cut in half. On the way back the walls sweep them out one after the other, and the row follows. */
const SWEPT = [15, 90] as const;
/** The front of the tower reaches down to the ground in the row, and on the card only as far as the tower. */
const FRONT = { gone: 50, back: 75, ms: 50 };
const BACK = { from: 60, ms: 60 };
const swept = (across: Spring, p: number) => (p <= 0 ? SWEPT[1] : Math.max(SWEPT[0], Math.min(SWEPT[1], later(across, p))));

interface Curve {
  readonly from: number;
  readonly to: number;
  readonly easing: string;
}
/** Something that neither of the two springs says alone, from how far it is upwards and sideways: its ends, and the way between them. */
function curve({ up, across, ms }: PassageStage, of: (p: number, q: number) => number): Curve {
  const values = bake(ms, (t) => of(up.at(t).position, across.at(t).position));
  const [from, to] = [values[0]!, values.at(-1)!];
  return { from, to, easing: from === to ? 'linear' : `linear(${values.map((value) => ((value - from) / (to - from)).toFixed(4)).join()})` };
}
const along = ({ ms, now }: PassageStage, el: HTMLElement, { from, to, easing }: Curve, frame: (value: number) => Keyframe): Animation =>
  play(el, [frame(from), frame(to)], { duration: ms, easing, fill: 'both' }, now);

/** For what is on the tower: how far its middle has to go sideways, and how high the front of the card is. */
interface Way {
  readonly x: number;
  readonly front: number;
}
const ways = new WeakMap<HTMLElement, Way>();
function wayOf({ rest, card, dx }: MorphPlan['pairs'][number], still: boolean): Way {
  const known = still ? undefined : ways.get(card);
  if (known) return known;
  const letters = isText(rest) && isText(card);
  const way = { x: letters ? dx + (card.offsetWidth - rest.offsetWidth) / 2 : dx, front: card.dataset.morph === 'leaf' ? card.offsetHeight : 0 };
  ways.set(card, way);
  return way;
}

/**
 * What is on the tower keeps its place there: sideways it goes with the right wall and grows with the tower, and upwards
 * it is as far as the tower, which is `climb`. The front of the card is never longer than that, so it stays clear of what
 * is under it.
 */
function ride(stage: PassageStage, { rest, card, dy, scale, scaleY }: MorphPlan['pairs'][number], { x, front }: Way, climb: Curve): Animation[] {
  const { plan, up, across, ms } = stage;
  const high = plan.to.h - plan.from.h;
  const wall: Curve = { from: across.from, to: across.to, easing: across.easing(ms) };
  const grown = (q: number) => [1 + (scale - 1) * q, 1 + (scaleY - 1) * q] as const;
  const above = [
    along(stage, card, wall, (q) => {
      const [sx, sy] = grown(q);
      return { transform: `translateX(${x * (q - 1)}px) scale(${sx / scale}, ${front ? 1 : sy / scaleY})` };
    }),
    along(stage, card, climb, (tower) => {
      const left = 1 - tower;
      return front ? { translate: `0px ${(RISE * left) / 2}px`, scale: `1 ${1 - (RISE * left) / front}` } : { translate: `0px ${(dy - high) * left}px` };
    }),
  ];
  // The letters of the row are not to be seen on the way up.
  if (up.to === 1 && !front) return above;
  const below = curve(stage, (p) => -high * p - (dy - high) * risen(p));
  return [
    ...above,
    along(stage, rest, wall, (q) => ({ transform: `translateX(${x * q}px) scale(${grown(q).join()})` })),
    along(stage, rest, below, (y) => ({ translate: `0px ${y}px` })),
  ];
}

/** `deep`: how far below its place the card starts, together with everything on it. */
function contents(stage: PassageStage, deep: number): Animation[] {
  const { plan, card: whole, up, across, now, still } = stage;
  const opening = up.to === 1;
  const clear = clearance(stage, deep);
  const [pairs, others] = [plan.pairs.filter(grows), plan.pairs.filter((pair) => !grows(pair))];
  const leaving = [...plan.leaving, ...others.map(({ rest }) => rest)];
  const reveals = [...plan.reveals.map(({ el }, i) => ({ el, clear: clear[i]! })), ...others.map(({ card }) => ({ el: card, clear: 0 }))];
  /** From which part of the way on the walls are past the right end of it. The handle on the song is on them. */
  const origin = whole.getBoundingClientRect();
  const past = (el: HTMLElement) =>
    el.dataset.fade === 'ground' || el.dataset.part === 'seek' ? 0 : (boxOf(el, origin).r + 4 - plan.from.w) / Math.max(1, plan.to.w - plan.from.w);
  const wide = new Map(reveals.map(({ el }) => [el, Math.min(LATEST, past(el))]));
  const all = [...pairs.flatMap(({ rest, card }) => [rest, card]), ...leaving, ...reveals.map(({ el }) => el)];
  // Read before anything starts: what an interrupted movement has left behind still counts.
  const seen = new Map(all.map((el) => [el, still ? null : opacityOf(el)]));
  const towers = new Map(pairs.filter(({ card }) => TOWER.has(card.dataset.morph!)).map((pair) => [pair, wayOf(pair, still)]));
  const climb = towers.size > 0 ? curve(stage, risen) : undefined;
  const running: Animation[] = [];
  const fade = (el: HTMLElement, rested: number, to: number, delay: number, duration: number) =>
    running.push(play(el, [{ opacity: seen.get(el) ?? rested }, { opacity: to }], { duration, delay, fill: 'both' }, now));
  /** When this much of the height is left, in ms. */
  const left = (p: number) => later(up, p);
  const reached = left;

  const landing = opening ? 0 : left(0.06);
  for (const pair of pairs) {
    const { rest, card, dx, dy, scale, scaleY } = pair;
    const tower = towers.get(pair);
    const origin = !tower && isText(card) && isText(rest) ? '0 50%' : '50% 50%';
    rest.style.transformOrigin = origin;
    card.style.transformOrigin = origin;
    if (tower && climb) {
      running.push(...ride(stage, pair, tower, climb));
      fade(card, 1, opening ? 1 : 0, landing, 1);
      if (card.dataset.morph !== 'leaf') fade(rest, opening ? 1 : 0, opening ? 0 : 1, landing, 1);
      else if (opening) fade(rest, 1, 0, 0, FRONT.gone);
      else fade(rest, 0, 1, FRONT.back, FRONT.ms);
      continue;
    }
    // Sideways as fast as up, or they would run into each other.
    const own = { ...stage, across: up };
    if (card.dataset.morph === LAST) {
      const way = curve(stage, (p, q) => p + (q - p) * LEAN);
      running.push(
        ...travel(rest, none, [0, -dy], own, { x: [1, scale], y: [1, scaleY] }),
        ...travel(card, none, [dy - deep, 0], own, { x: [1 / scale, 1], y: [1 / scaleY, 1] }),
        along(stage, rest, way, (p) => ({ translate: `${dx * p}px 0px` })),
        along(stage, card, way, (p) => ({ translate: `${dx * (p - 1)}px 0px` })),
      );
    } else {
      running.push(
        ...travel(rest, [0, dx], [0, -dy], own, { x: [1, scale], y: [1, scaleY] }),
        ...travel(card, [-dx, 0], [dy - deep, 0], own, { x: [1 / scale, 1], y: [1 / scaleY, 1] }),
      );
    }
    if (PLATED.has(card.dataset.morph!)) {
      const at = opening ? reached(0.3) : left(0.65);
      fade(card, opening ? 0 : 1, opening ? 1 : 0, at, HANDOVER);
      fade(rest, opening ? 1 : 0, opening ? 0 : 1, at, HANDOVER);
      continue;
    }
    fade(card, 1, opening ? 1 : 0, landing, HANDOVER);
    fade(rest, opening ? 1 : 0, opening ? 0 : 1, Math.max(0, landing - HANDOVER / 2), HANDOVER);
  }
  for (const el of leaving) {
    if (opening) fade(el, 1, 0, 0, 50);
    else fade(el, 0, 1, BACK.from, BACK.ms);
  }
  for (const { el, clear } of reveals) {
    if (opening) fade(el, 0, 1, Math.max(25, reached(clear), later(across, wide.get(el)!) - EARLY), 70);
    else {
      // Gone before anything crosses it, too.
      const end = Math.min(swept(across, wide.get(el)!), clear > 0 ? Math.max(SWEPT[0], left(clear)) : SWEPT[1]);
      fade(el, 1, 0, Math.max(0, end - 50), Math.min(50, end));
    }
  }
  return running;
}

/** The handle on the song stays where the light ends, all the way. */
function rail({ card, plan, up, across, ms, now }: PassageStage): Animation[] {
  const seek = card.querySelector<HTMLElement>("[data-part='seek']");
  if (!seek) return [];
  const narrow = (plan.from.w - 30) / (plan.to.w - 30);
  return travel(seek, [0, 0], [0, 0], { up: across, across: up, ms, now }, { x: [narrow, 1], y: [1, 1] });
}

export function widget(stage: PassageStage): Animation[] {
  const { outer, inner, plan } = stage;
  const [x, y] = [plan.to.w - plan.from.w, plan.to.h - plan.from.h];
  return [...contents(stage, y), ...rail(stage), ...travel(outer, [-x - SHADE, -SHADE], [y, 0], stage), ...travel(inner, [x + SHADE, SHADE], none, stage)];
}

/** Pictures do not have to be read: they are there early, all at once, and the walls cut them off. */
const PICTURES = { from: 60, ms: 80, kept: 60, gone: 50 };

/** What is read as one and comes as one: who it is, each of its windows, and what can be done with it. */
interface Column {
  readonly el: HTMLElement;
  readonly picture: boolean;
  /** Which wall it is fixed to: it comes out of the house together with that one. */
  readonly right: boolean;
  /** From which part of the way on the walls have room for it. */
  readonly after: number;
}
/** Where the letters on it end. */
function wordsEnd(el: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  return el.childElementCount > 0 ? range.getBoundingClientRect().right : 0;
}
function columnsOf(card: HTMLElement, from: number): Column[] {
  const origin = card.getBoundingClientRect();
  const large = (el: HTMLElement) => el.offsetWidth > origin.width * 0.75;
  const pictures = card.querySelector('.frame')?.closest('ul');
  // A menu that is the whole card comes in its parts.
  const groups = [...card.querySelectorAll<HTMLElement>("header, [role='menu']")].filter((el) => !large(el) || el.tagName === 'HEADER');
  if (pictures) groups.push(pictures);
  const single = [...card.querySelectorAll<HTMLElement>('[data-fade]')].filter((el) => !groups.some((group) => group.contains(el)));
  const found = [...groups, ...single]
    .filter((el) => el.checkVisibility())
    .map((el) => {
      const menu = groups.includes(el) && el.role === 'menu';
      // Next to pictures it has its place from the start and waits for the wall. Otherwise it comes with the wall.
      const right = menu && !pictures;
      const parts = groups.includes(el) ? [...el.querySelectorAll<HTMLElement>('[data-fade]')] : [el];
      const boxes = parts.map((part) => boxOf(part, origin));
      const ends = menu && !right ? parts.map((part) => wordsEnd(part) - origin.left) : boxes.map(({ l, r }) => (right ? origin.width - l : r));
      const [t, b] = [Math.min(...boxes.map(({ t }) => t)), Math.max(...boxes.map(({ b }) => b))];
      return { el, picture: el === pictures, right, reach: Math.max(...ends) + 6, t, b };
    })
    .sort((a, b) => a.reach - b.reach);
  // The narrow ones first. A wider one waits until it does not stand on what has come out with the other wall.
  return found.map(({ el, picture, right, reach, t, b }, i) => {
    const facing = found.slice(0, i).filter((other) => other.right !== right && other.t < b && t < other.b);
    const need = reach + Math.max(0, ...facing.map((other) => other.reach));
    return { el, picture, right, after: Math.min(LATEST, Math.max(0, (need - from) / Math.max(1, origin.width - from))) };
  });
}

/** Looked at once, while all of it stands still. */
const columns = new WeakMap<MorphPlan, Column[]>();

/** A card on a house: the walls open to both sides of it while the roof goes up. */
export function perched(stage: PerchStage): Animation[] {
  const { ground, cutter, outer, inner, perch, card, plan, across, now, still } = stage;
  const top = Number(ground.querySelector<HTMLElement>('[data-top]')?.dataset.top ?? 0);
  const drop = CARRY + top;
  const left = perch.anchor.x - perch.x;
  const right = perch.w - left - perch.anchor.w;
  const opening = across.to === 1;
  const known = columns.get(plan) ?? columnsOf(card, perch.anchor.w);
  columns.set(plan, known);
  const seen = new Map(known.map(({ el }) => [el, still ? 1 - across.to : opacityOf(el)]));
  return [
    ...travel(ground, [left, 0], [drop, 0], stage),
    ...travel(cutter, [left + half, 0], none, stage),
    ...travel(outer, [-(left + right + 2 * half + SHADE), -SHADE], [perch.h + drop, 0], stage),
    ...travel(inner, [right + half + SHADE, SHADE], none, stage),
    ...known.flatMap(({ el, picture, right: fixed, after }) => {
      const at = later(across, after);
      const words = opening ? { delay: Math.max(25, at - EARLY), duration: EARLY } : { delay: Math.max(0, at - 40), duration: Math.min(40, at) };
      const shown = opening ? { delay: still ? PICTURES.from : 0, duration: PICTURES.ms } : { delay: PICTURES.kept, duration: PICTURES.gone };
      const timing = picture ? shown : words;
      return [
        ...travel(el, [fixed ? -right : left, 0], none, stage),
        play(el, [{ opacity: seen.get(el)! }, { opacity: across.to }], { ...timing, fill: 'both' }, now),
      ];
    }),
    // The engine waits for this one.
    play(card, [{ opacity: 1 }, { opacity: 1 }], { duration: stage.ms }, now),
  ];
}
