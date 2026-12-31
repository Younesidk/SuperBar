/**
 * Silhouette  Six-sided tiles in two rows that fit into each other, and long pointed ones that carry the zigzag to the end.
 * Structure   One comb: every neighbour stands half a tile higher or lower, and between two edges there is always the same gap.
 * Opening     A tile grows along its slanted edges. The card of an app stands on it like the next tile of the comb.
 * App state   An empty place, a tile, a coloured one with a lit rim, one lit side for every window, one that has turned.
 * Motion      Quick and even, and a small click at the end.
 */
import { play } from '$design/motion';
import { grow, travel } from '$design/morph';
import { bake } from '$design/spring';
import type { MakeTheme, PassageStage, PerchStage, Piece, Point } from '../contract';
import AppMark from './AppMark.svelte';
import { BOTTOM, CARRY, CELL, chosenOf, END, GAP, hexagon, HOME, isUp, liftOf, LIP, NEXT, OVER, PEEP, RISE, ROW, rowOf, START, STEP, TIP, TOOTH } from './cells';
import './comb.css';
import { ahead, BEYOND, pointsOf, standPoints, tileOf } from './sheet';
import Surface from './Surface.svelte';

/**
 * Two copies of a thing are one thing on the screen as long as they are equally large. So a button is measured by the
 * sign on it, and not by the plate that only the card has.
 */
const alike = (stage: PassageStage): PassageStage => ({
  ...stage,
  plan: {
    ...stage.plan,
    pairs: stage.plan.pairs.map((pair) => {
      const [a, b] = [pair.rest, pair.card].map((el) => el.querySelector(':scope > svg'));
      if (!a || !b) return pair;
      const scale = widthOf(b) / widthOf(a);
      return { ...pair, scale, scaleY: scale };
    }),
  },
});
const widthOf = (el: Element) => Number.parseFloat(getComputedStyle(el).width);

const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Timing = { readonly delay?: number; readonly duration: number };
const fade = (el: HTMLElement, from: number, to: number, timing: Timing, now: number) =>
  play(el, [{ opacity: from }, { opacity: to }], { ...timing, fill: 'both' }, now);
const seen = ({ still }: PassageStage, el: HTMLElement, rested: number) => (still ? rested : Number(getComputedStyle(el).opacity));

/**
 * The cover fills the corners of its tile on the way, where the picture is the same on both copies. The plate of the
 * button comes up around its sign as soon as nothing is in its way.
 */
const CHANGE = [
  ['[data-part=cover]', { delay: 100, duration: 60 }],
  ['[data-morph=play]', { delay: 70, duration: 70 }],
] as const;
const CHANGE_BACK = { duration: 45 };
const RETURN = { delay: 80, duration: 80 };

/**
 * The contents as usual, but with the plates in their right shape.
 * What was in the row before is back early, or the tile would be empty for a while.
 */
function contents(stage: PassageStage): Animation[] {
  const { plan, up, across, now, ms } = stage;
  const opening = up.to === 1;
  const plates = plan.pairs.flatMap(({ rest, card }) => CHANGE.flatMap(([which, time]) => (card.matches(which) ? [{ rest, card, time }] : [])));
  const [covered, back] = [
    plates.map((plate) => ({ ...plate, from: seen(stage, plate.card, 1 - up.to) })),
    plan.leaving.map((el) => ({ el, from: seen(stage, el, 0) })),
  ];
  return [
    // The engine would bring them back late. They have a fade of their own below.
    ...grow.contents(opening ? stage : { ...stage, plan: { ...plan, leaving: [] } }),
    // The words grow towards the buttons beside them, so those get out of the way first.
    ...plan.pairs.flatMap(({ rest, card, dx }) => {
      if (rest.tagName !== 'BUTTON') return [];
      const way = bake(ms, (t) => across.at(t).position).map(ahead);
      return [along(stage, rest, way.map((p) => dx * p)), along(stage, card, way.map((p) => dx * (p - 1)))];
    }),
    // The copy in the row stays under the one on the card until that one is opaque.
    ...covered.flatMap(({ rest, card, from, time }) => {
      const hidden = Math.min(1, (time.delay + time.duration) / ms);
      const stays = [{ opacity: 1 }, { opacity: 1, offset: hidden }, { opacity: opening ? 0 : 1, offset: hidden }, { opacity: opening ? 0 : 1 }];
      return [play(rest, stays, { duration: ms, fill: 'both' }, now), fade(card, from, up.to, opening ? time : CHANGE_BACK, now)];
    }),
    ...(opening ? [] : back.map(({ el, from }) => fade(el, from, 1, RETURN, now))),
  ];
}

/** Sideways, on a way of its own. `y`: how far down it is meanwhile. */
const along = ({ ms, now }: Pick<PassageStage, 'ms' | 'now'>, el: HTMLElement, xs: readonly number[], y: number | readonly number[] = 0) =>
  play(el, xs.map((x, i) => ({ translate: `${x.toFixed(2)}px ${(typeof y === 'number' ? y : y[i]!).toFixed(2)}px` })), { duration: ms, fill: 'both' }, now);

/** Whether the tile stands in the upper row. */
const isHigh = (row: HTMLElement) => row.closest('[data-island]')?.querySelector(':scope > [data-part=surface] > .comb-tile.up') !== null;

/** Where it is in the row or on the card at rest, whatever moves it at the moment. */
function placeIn(root: HTMLElement, el: HTMLElement): Point {
  let [x, y] = [0, 0];
  for (let it: Element | null = el; it instanceof HTMLElement && it !== root && root.contains(it); it = it.offsetParent) {
    x += it.offsetLeft;
    y += it.offsetTop;
  }
  return { x, y };
}

/**
 * Cuts the card off at the edge of its tile, the cut corners included. A box can only follow one corner that moves, so
 * there is one for each: the first one goes with the upper left corner, the one in it with the upper right one, and the
 * innermost with the lower right one. Their shapes are in comb.css. Only their places change, so nothing is painted again.
 *
 * The sides of the tile lean, so their way is not the one of a spring. What leaves the row goes along with them, and so
 * does the clock, which lies at the end of its row.
 */
function clipped(stage: PassageStage, shares: readonly number[]): Animation[] {
  const { row, card, outer, inner, plan: { from, to, leaving, pairs }, up, across, ms, now } = stage;
  const cutter = outer.parentElement!;
  const high = isHigh(row);
  const way = bake(ms, (t) => across.at(t).position);
  const sheets = bake(ms, (t) => {
    const [x, y] = [across.at(t).position, up.at(t).position];
    return tileOf({ w: mix(from.w, to.w, x), h: Math.max(ROW, mix(from.h, to.h, y)) }, to.h, high);
  });
  const lefts = sheets.map(({ l }) => l + BEYOND);
  const rights = sheets.map(({ r }) => r - to.w - (high ? BEYOND : 0));
  // The two ends of the lower side, as far as they are from the row, and how far the right one is from where the springs alone would have it.
  const starts = sheets.map(({ l, left }) => l + left - TIP);
  const ends = sheets.map(({ r, right }) => r - right + TIP - from.w);
  const open = tileOf(to, to.h, high);
  const off = ends.map((end, i) => end - way[i]! * (open.r - open.right + TIP - from.w));
  const y = to.h - from.h;
  const upwards = { up, across: up, ms, now };
  return [
    along(stage, cutter, lefts),
    along(stage, outer, rights.map((x, i) => x - lefts[i]!)),
    along(stage, card, rights.map((x) => -x)),
    ...travel(cutter, [0, 0], [y, 0], upwards),
    ...travel(inner, [0, 0], [-y, 0], upwards),
    ...leaving.map((el, k) => along(stage, el, starts.map((start, i) => mix(start, Math.min(start, ends[i]!), shares[k]!)))),
    ...pairs.flatMap(({ rest, card: other, dx }) => {
      if (!rest.closest('[data-part=leaf]')) return [];
      return [along(stage, rest, way.map((x, i) => dx * x + off[i]!)), along(stage, other, way.map((x, i) => dx * (x - 1) + off[i]!))];
    }),
  ];
}

/** How far along the row everything is that leaves it, 0 to 1. */
const sharesOf = ({ row, plan: { from, leaving } }: PassageStage) => leaving.map((el) => placeIn(row, el).x / Math.max(1, from.w - el.offsetWidth));

const APPEAR = { delay: 50, duration: 80 };
const DISAPPEAR = { duration: 80 };
/** How far the menu is from the upper edge of a card that is only just high enough for it. */
const UNDER = 6;

/**
 * The card of an app stands on the comb from the beginning, and grows from there upwards and to both sides. What is on
 * it hangs from its upper left corner and goes along with it. So it never crosses that corner, and is there early.
 * The menu beside the windows is right under the upper edge until it has come to its place. So all of its rows are there
 * as soon as the card is high enough for them.
 */
function standing(stage: PerchStage): Animation[] {
  const { card, cutter, ground, outer, inner, perch, plan: { to }, up, across, ms, now } = stage;
  const left = perch.anchor.x - perch.x;
  const right = perch.w - left - perch.anchor.w;
  const app = upper(stage);
  // The contents end above the notch for an app that comes up into the card.
  const above = app ? RISE : 0;
  const rest = bake(ms, (t) => 1 - ahead(across.at(t).position));
  const menu = card.querySelector<HTMLElement>(".menu > [role='menu'].list");
  const under = menu ? Math.max(0, placeIn(card, menu).y - UNDER) : 0;
  const lower = bake(ms, (t) => -clamp(to.h * (1 - up.at(t).position), 0, under));
  const shown = seen(stage, card, 1 - up.to);
  return [
    // The first one, because it reads where the app is.
    ...(app ? [docking(stage, app)] : []),
    fade(card, shown, up.to, up.to === 1 ? APPEAR : DISAPPEAR, now),
    along(stage, ground, rest.map((p) => left * p)),
    along(stage, cutter, rest.map((p) => -right * p), -above),
    along(stage, inner, rest.map((p) => (left + right) * p)),
    ...travel(outer, [0, 0], [above + to.h, above], { up, across: up, ms, now }),
    ...(under > 0 ? [along(stage, menu!, lower.map(() => 0), lower)] : []),
  ];
}

/** The app the card stands on, if that is in the upper row. On the way back it is not the chosen one any more. */
function upper({ row, perch: { anchor } }: PerchStage): HTMLElement | null | undefined {
  const middle = row.getBoundingClientRect().left + anchor.x + anchor.w / 2;
  return [...row.querySelectorAll('.comb-cell.up')].map((cell) => cell.parentElement).find((app) => {
    const { left, width } = app!.getBoundingClientRect();
    return Math.abs(left + width / 2 - middle) < CELL / 2;
  });
}

/** It comes up into its card, as fast as the card itself. */
function docking({ up, ms, now }: PerchStage, app: HTMLElement): Animation {
  const from = getComputedStyle(app).translate;
  // The stylesheet has set off as well, for apps that change places on an open card.
  for (const it of app.getAnimations()) if (it instanceof CSSTransition && it.transitionProperty === 'translate') it.cancel();
  return play(app, [{ translate: from }, { translate: `0px ${-STEP - RISE * up.to}px` }], { duration: ms, easing: up.easing(ms), fill: 'both' }, now);
}

const SLIDE = { period: 240, ratio: 0.84 };

const tooth: readonly Point[] = [
  { x: -TOOTH.foot, y: 0 },
  { x: -TOOTH.top, y: TOOTH.h },
  { x: TOOTH.top, y: TOOTH.h },
  { x: TOOTH.foot, y: 0 },
];

const make: MakeTheme = () => ({
  id: 'comb',
  geometry: {
    bottom: BOTTOM,
    row: ROW,
    above: 0,
    gap: NEXT,
    leastGap: NEXT,
    side: 16,
    lift: (place, id) => (id !== 'apps' && isUp(place) ? STEP : 0),
    grow: 'right',
    reserve: BOTTOM + ROW + STEP + 6,
    away: 110,
    hit: 'outline',
    shade: { side: 2, top: 2 },
    apps: { cell: CELL, start: START, end: END, icon: 30, top: () => OVER + LIP, corner: 0, card: { perch: -LIP } },
  },
  motion: {
    // Sideways everything moves alike, or the gap between a card and the tile it pushes would not stay the same.
    open: { across: SLIDE, up: { period: 290, ratio: 0.82 } },
    close: { across: SLIDE, up: { period: 210, ratio: 1 } },
    slide: SLIDE,
    nudge: { period: 170, ratio: 0.8 },
  },
  Surface,
  AppMark,
  passage: {
    play: (stage) => {
      // Whatever is read is read before the first thing moves, or the page is laid out again every time.
      const shares = sharesOf(stage);
      return [...contents(alike(stage)), ...clipped(stage, shares)];
    },
    perched: standing,
  },
  outline: ({ islands, apps }) =>
    islands.flatMap(({ id, x, y, w, h, perch }, place): Piece[] => {
      const move = (points: readonly Point[], dx: number, dy: number) => points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      if (id !== 'apps' || !apps) return [{ key: id, points: move(pointsOf(tileOf({ w, h }, h, isUp(place))), x, BOTTOM + y) }];

      const cell = (key: string, dx: number, dy: number): Piece => ({ key, points: move(hexagon(), x + HOME + dx, BOTTOM + ROW / 2 + dy) });
      const { index: chosen, up } = chosenOf(apps, place);
      const { drag } = apps;
      return [
        cell('start', 0, liftOf(rowOf(-1, place))),
        ...[...apps.apps.map((app) => app.name), ...(apps.more ? ['more'] : [])].flatMap((name, i) => {
          const at = cell(name, (i + 1) * CELL, liftOf(rowOf(i, place)));
          if (drag?.index === i) return [at, cell(`${name} up`, CELL + drag.x, CARRY)];
          if (chosen !== i) return [at];
          // It has come up into its card or into the pictures of its windows. The mouse still finds it in its place.
          if (up) return [at, cell(`${name} up`, (i + 1) * CELL, STEP + (perch ? RISE : PEEP))];
          // The pictures come down to it, as the card does.
          return perch ? [at] : [at, { key: `${name} down`, points: move(tooth, x + HOME + (i + 1) * CELL, BOTTOM + ROW + GAP) }];
        }),
        ...(perch
          ? [{
              key: 'perch',
              points: move(standPoints({ w: perch.w, h: perch.h, at: perch.anchor.x + perch.anchor.w / 2 - perch.x, low: !up, joined: 1 }), perch.x, BOTTOM + perch.y),
            }]
          : []),
      ];
    }),
});

export default make;
