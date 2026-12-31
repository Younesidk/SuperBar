import { Spring, type SpringSpec, type SpringState } from './spring';

/** The time every animation in the current frame shares, in ms. */
export const clock = (): number => Number(document.timeline.currentTime ?? performance.now());

export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fades that replace movement when the user asks for less of it. */
export const REDUCED_FADE = 120;

/** Starts an animation pinned to `now`, so its position at any later moment is known exactly. */
export function play(
  el: Element,
  frames: Keyframe[],
  timing: { duration: number; delay?: number; fill?: FillMode; easing?: string },
  now: number,
): Animation {
  const animation = el.animate(frames, {
    duration: Math.max(1, timing.duration),
    delay: timing.delay ?? 0,
    fill: timing.fill ?? 'none',
    easing: timing.easing ?? 'linear',
  });
  animation.startTime = now;
  made.set(animation, {
    el,
    properties: Object.keys(frames[0] ?? {}).filter((name) => !BESIDES.has(name)),
    whole: timing.fill === 'both' || (timing.fill === 'forwards' && !timing.delay),
    turn: ++turns,
  });
  return animation;
}

const BESIDES = new Set(['offset', 'easing', 'composite']);
interface Made {
  readonly el: Element;
  readonly properties: readonly string[];
  /** It also says what holds before it begins and after it is over. */
  readonly whole: boolean;
  /** Which one it was, counted from the beginning. */
  readonly turn: number;
}
const made = new WeakMap<Animation, Made>();
let turns = 0;

/**
 * Leaves out what an animation that was started later says about the same property of the same element. That one counts anyway,
 * but with two of them the browser cannot hand the movement to the graphics card. It then moves the element by itself,
 * one frame late, and at full speed contents run up to 50 px behind their card.
 */
export function lastWord(animations: readonly Animation[]): Animation[] {
  const said = new Map<Element, Set<string>>();
  const turnOf = (animation: Animation) => made.get(animation)?.turn ?? 0;
  return animations
    .toSorted((a, b) => turnOf(b) - turnOf(a))
    .filter((animation) => {
      const known = made.get(animation);
      if (!known) return true;
      const { el, properties, whole } = known;
      const later = said.get(el) ?? new Set();
      if (properties.every((name) => later.has(name))) return animation.cancel(), false;
      if (whole) said.set(el, new Set([...later, ...properties]));
      return true;
    });
}

/** One number that springs. Ask it where it is, tell it where to go. */
export class Track {
  #spring: Spring;
  #start = 0;

  constructor(value: number) {
    this.#spring = new Spring({ period: 1, ratio: 1 }, value, value);
  }

  get target(): number {
    return this.#spring.to;
  }

  at(now: number): SpringState {
    return this.#spring.at(now - this.#start);
  }

  set(value: number): void {
    this.#spring = new Spring(this.#spring.spec, value, value);
  }

  to(target: number, spec: SpringSpec, now: number): Spring {
    this.#spring = this.#spring.retarget(now - this.#start, target, spec);
    this.#start = now;
    return this.#spring;
  }
}
