/**
 * Springs with a known formula. Every value on screen that moves is one of these, so position and
 * velocity can be read at any moment without a frame loop, and a new spring can take over mid-flight.
 *
 * Time is in milliseconds, velocity in units per millisecond.
 */

export interface SpringSpec {
  /** Undamped period in ms. Lower is quicker. */
  readonly period: number;
  /** Damping ratio. 1 never overshoots; below 1 it does, a little. */
  readonly ratio: number;
}

export interface SpringState {
  readonly position: number;
  readonly velocity: number;
}

/** The named springs. Nothing in the interface uses a duration or curve that is not here. */
export const springs = {
  /** An island opening into its card. A breath of overshoot, about 0.5 %. */
  open: { period: 300, ratio: 0.86 },
  /** The same island folding back. Quicker, no overshoot. */
  close: { period: 230, ratio: 1 },
  /** Neighbours sliding aside, islands arriving and leaving, reordering. */
  slide: { period: 280, ratio: 0.9 },
  /** Icons lifting, buttons pressing, seats filling. */
  nudge: { period: 190, ratio: 0.8 },
} as const satisfies Record<string, SpringSpec>;

export type SpringName = keyof typeof springs;

/** One spring for both directions, or one for each: something can rise first and spread afterwards. */
export type Pace = SpringSpec | { readonly across: SpringSpec; readonly up: SpringSpec };

export const acrossOf = (pace: Pace): SpringSpec => ('across' in pace ? pace.across : pace);
export const upOf = (pace: Pace): SpringSpec => ('up' in pace ? pace.up : pace);

/** Distance from the target, as a function of time. */
function displacement(spec: SpringSpec, y0: number, v0: number, t: number): SpringState {
  const w = (2 * Math.PI) / spec.period;
  const z = spec.ratio;
  if (z < 1) {
    const wd = w * Math.sqrt(1 - z * z);
    const a = y0;
    const b = (v0 + z * w * y0) / wd;
    const e = Math.exp(-z * w * t);
    const c = Math.cos(wd * t);
    const s = Math.sin(wd * t);
    return {
      position: e * (a * c + b * s),
      velocity: e * ((b * wd - z * w * a) * c - (a * wd + z * w * b) * s),
    };
  }
  if (z === 1) {
    const b = v0 + w * y0;
    const e = Math.exp(-w * t);
    return { position: e * (y0 + b * t), velocity: e * (b - w * (y0 + b * t)) };
  }
  const root = Math.sqrt(z * z - 1);
  const r1 = -w * (z - root);
  const r2 = -w * (z + root);
  const c2 = (v0 - r1 * y0) / (r2 - r1);
  const c1 = y0 - c2;
  const e1 = c1 * Math.exp(r1 * t);
  const e2 = c2 * Math.exp(r2 * t);
  return { position: e1 + e2, velocity: r1 * e1 + r2 * e2 };
}

/** Milliseconds between the points of an easing. The browser draws straight lines between them. */
const EASING_STEP = 4;
const easings = new Map<string, string>();

export class Spring {
  readonly spec: SpringSpec;
  readonly from: number;
  readonly to: number;
  readonly velocity: number;

  constructor(spec: SpringSpec, from: number, to: number, velocity = 0) {
    this.spec = spec;
    this.from = from;
    this.to = to;
    this.velocity = velocity;
  }

  /** Position and velocity `t` ms after the start. */
  at(t: number): SpringState {
    if (t <= 0) return { position: this.from, velocity: this.velocity };
    const y = displacement(this.spec, this.from - this.to, this.velocity, t);
    return { position: this.to + y.position, velocity: y.velocity };
  }

  /** The moment after which the spring stays within `epsilon` of its target, in ms. */
  settle(epsilon = 0.001): number {
    const step = 1000 / 240;
    // The envelope bounds everything that follows, so walking back from it finds the last exit.
    const w = (2 * Math.PI) / this.spec.period;
    const z = this.spec.ratio;
    const decay = z <= 1 ? z * w : w * (z - Math.sqrt(z * z - 1));
    const size = Math.abs(this.from - this.to) + Math.abs(this.velocity) / w;
    if (size <= epsilon) return 0;
    let t = Math.log(size / epsilon) / decay + this.spec.period;
    while (t > 0 && Math.abs(this.at(t).position - this.to) <= epsilon) t -= step;
    return Math.max(0, t + step);
  }

  /** The first moment the spring reaches `value`, in ms. Infinity if it never does. */
  timeAt(value: number): number {
    const side = Math.sign(this.from - value);
    if (side === 0) return 0;
    const end = this.settle(1e-4);
    const step = 1000 / 240;
    for (let t = step; t <= end + step; t += step) {
      if (Math.sign(this.at(t).position - value) === side) continue;
      let lo = t - step;
      let hi = t;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        if (Math.sign(this.at(mid).position - value) === side) lo = mid;
        else hi = mid;
      }
      return hi;
    }
    return Infinity;
  }

  /**
   * The spring's velocity relative to the distance it has to go. Two springs of the same kind and
   * the same pace trace the same curve, so one easing can drive both.
   */
  get pace(): number {
    const distance = this.to - this.from;
    return distance === 0 ? (this.velocity === 0 ? 0 : Infinity) : this.velocity / distance;
  }

  /** The curve from `from` to `to` as a CSS `linear()` easing lasting `duration` ms. */
  easing(duration: number): string {
    // Between two equal values nothing moves, whatever the curve. A trace of the last movement can still be left here.
    if (!Number.isFinite(this.pace)) return 'linear';
    const key = `${this.spec.period} ${this.spec.ratio} ${this.pace.toFixed(5)} ${duration.toFixed(1)}`;
    const known = easings.get(key);
    if (known) return known;
    const unit = new Spring(this.spec, 0, 1, this.pace);
    const last = Math.max(1, Math.ceil(duration / EASING_STEP));
    const stops = Array.from({ length: last + 1 }, (_, i) =>
      i === last ? '1' : String(Number(unit.at((duration * i) / last).position.toFixed(4))),
    );
    const easing = `linear(${stops.join(', ')})`;
    if (easings.size > 40) easings.clear();
    easings.set(key, easing);
    return easing;
  }

  /** The spring that takes over `t` ms from now, keeping position and velocity. */
  retarget(t: number, to: number, spec: SpringSpec = this.spec): Spring {
    const now = this.at(t);
    return new Spring(spec, now.position, to, now.velocity);
  }
}

/** Samples per second for baked keyframes. The compositor interpolates between them. */
const SAMPLE_RATE = 120;

/**
 * Turns a function of time into evenly spaced samples, first and last included. For motion that one
 * easing cannot describe: two springs of different pace in one transform.
 */
export function bake<T>(duration: number, sample: (t: number) => T): T[] {
  const count = Math.max(2, Math.ceil((duration * SAMPLE_RATE) / 1000) + 1);
  return Array.from({ length: count }, (_, i) => sample((duration * i) / (count - 1)));
}

/** The spring as a CSS `linear()` easing, for plain transitions such as hover. */
export function toLinear(spec: SpringSpec): { easing: string; duration: number } {
  const spring = new Spring(spec, 0, 1);
  const duration = Math.round(spring.settle(0.004));
  return { easing: spring.easing(duration), duration };
}
