import { play } from '$design/motion';
import { grow, NUB, playClip, travel, type MorphPlan } from '$design/morph';
import { bake } from '$design/spring';
import type { Passage, PassageStage, PerchStage } from '../contract';
import { ROW, sides, SLOPE } from './stone';

/** What appears comes up along the slant, once `when` of the way is behind it. */
const along = (plan: MorphPlan, when: (after: number) => number): MorphPlan => ({
  ...plan,
  reveals: plan.reveals.map((reveal) => ({ ...reveal, after: when(reveal.after), dx: -reveal.dy * SLOPE })),
});

/** How far a neighbour slips, in px. */
const SLIP = 6;

/**
 * The seams slide: while a stone opens, its neighbours do not only make room. The ones on the right are pushed up along
 * their seam and the ones on the left down, and they come back as they slow down. It depends on nothing but the speed
 * of the spring, so turning round half way is smooth.
 */
function slip({ row, across, ms, now }: PassageStage): Animation[] {
  const mine = row.closest<HTMLElement>('[data-island]')!;
  const from = mine.getBoundingClientRect().left;
  /** The fastest a spring gets on its way from 0 to 1. */
  const most = (2 * Math.PI) / across.spec.period / Math.E;
  return [...mine.closest('[data-theme]')!.querySelectorAll<HTMLElement>('[data-island]')]
    .filter((other) => other !== mine)
    .map((other) => [other, other.getBoundingClientRect().left > from ? 1 : -1] as const)
    .map(([other, side]) => {
      const steps = bake(ms, (t) => {
        const up = side * SLIP * Math.max(-1, Math.min(1, across.at(t).velocity / most));
        return { translate: `${(up * SLOPE).toFixed(2)}px ${(-up).toFixed(2)}px` };
      });
      return play(other, steps, { duration: ms }, now);
    });
}

/**
 * A card closes sideways first. What travels back into the row gets smaller at the same speed then, not with the height:
 * the cover of a song would hang out of the card on the left. Turned round half way it goes on from the size it has, so
 * that is looked at first. What comes back starts the movement, on top of the one it corrects.
 */
function shrink({ plan, up, across, ms, now, still }: Omit<PassageStage, 'row' | 'card'>): () => Animation[] {
  const opening = up.to === 1;
  if (still && opening) return () => [];
  const pace = opening ? up : across;
  const way = pace.to - pace.from;
  /** From the size in the row (0) to the one in the card (1). */
  const sizes = plan.pairs.map(({ rest, scale }) =>
    still || Math.abs(scale - 1) < 0.01 ? pace.from : (new DOMMatrix(getComputedStyle(rest).transform).a - 1) / (scale - 1),
  );
  const moves = ({ rest, card, dy, scale, scaleY }: MorphPlan['pairs'][number], i: number) => {
    const seen = sizes[i]!;
    const size = (t: number) => (Math.abs(way) < 0.001 ? pace.to : pace.to - ((pace.to - seen) * (pace.to - pace.at(t).position)) / way);
    const move = (el: HTMLElement, y: (p: number) => number, base: number, baseY: number) =>
      play(
        el,
        bake(ms, (t) => {
          const [s, p] = [size(t), up.at(t).position];
          return { transform: `translate(0px, ${y(p).toFixed(3)}px) scale(${((1 + (scale - 1) * s) / base).toFixed(5)}, ${((1 + (scaleY - 1) * s) / baseY).toFixed(5)})` };
        }),
        { duration: ms, fill: 'both' },
        now,
      );
    return [move(rest, (p) => -dy * p, 1, 1), move(card, (p) => dy * (1 - p), scale, scaleY)];
  };
  return () => plan.pairs.flatMap(moves);
}

/**
 * What travels between the row and the card, and what only the card has. On the way back the latter stays for `stay` ms
 * and then takes `fade` ms to go.
 */
function contents(stage: Omit<PassageStage, 'row' | 'card'>, when: (after: number) => number, stay: number, fade: number): Animation[] {
  const plan = along(stage.plan, when);
  const closing = stage.up.to === 0;
  const seen = closing ? plan.reveals.map(({ el }) => [el, stage.still ? 1 : Number(getComputedStyle(el).opacity)] as const) : [];
  const duration = stay + fade;
  const smaller = shrink(stage);
  return [
    ...grow.contents({ ...stage, plan }),
    ...smaller(),
    ...seen.map(([el, opacity]) => play(el, [{ opacity }, { opacity, offset: stay / duration }, { opacity: 0 }], { duration, fill: 'both' }, stage.now)),
  ];
}

/** When the contents of an app's card begin to show, in ms, and how long they stay on the way back. */
const SHOWN = 50;
const KEPT = 60;
/** How far the facets on both sides reach into a card, and how near its contents come to its edge. */
const FACET = 7;
const NEAR = 9;

/** The card rises out of the stone by itself. What is on it is cut off where the card ends at that moment. */
function perched({ ground, cutter, perch, ...stage }: PerchStage): Animation[] {
  const { outer, inner, up, across, ms, now } = stage;
  const left = perch.anchor.x - perch.x;
  /** The stone leans, so where the card stands on it the stone is further right than its cell. */
  const stone = sides(perch.anchor.w, perch.y);
  const [wayLeft, wayRight] = [left + stone.l, perch.w - left - stone.r];
  // It starts below the card's lower edge, where the top of the stone is.
  const high = perch.h + perch.y - ROW;
  const shown = Math.min(up.at(SHOWN).position, across.at(SHOWN).position);
  /** Where the card ends on a side that has `way` to go. Its facet is in front of the contents until it has passed them. */
  const edge = (way: number, t: number) => {
    const rest = way * (1 - across.at(t).position);
    return rest + Math.min(FACET, Math.max(0, (rest * FACET) / NEAR));
  };
  const sideways = (el: HTMLElement, x: (t: number) => number) =>
    play(el, bake(ms, (t) => ({ translate: `${x(t).toFixed(3)}px 0px` })), { duration: ms, fill: 'both' }, now);
  return [
    ...contents(stage, () => shown, KEPT, 50),
    ...travel(ground, [left, 0], [NUB, 0], stage),
    ...travel(outer, [0, 0], [high, 0], stage),
    ...travel(inner, [0, 0], [-high, 0], stage),
    sideways(cutter, (t) => edge(wayLeft, t)),
    sideways(outer, (t) => -edge(wayRight, t) - edge(wayLeft, t)),
    sideways(inner, (t) => edge(wayRight, t)),
  ];
}

export const passage: Passage = {
  // The facets of an island close over what only its card has, so that is gone at once.
  play: (stage) => [...contents(stage, (after) => Math.max(0.5, after), 0, 40), ...playClip(stage), ...slip(stage)],
  perched,
};
