import type { Size } from '$design/layout';
import { clock, play, reducedMotion, Track } from '$design/motion';
import { partTransform, type Box } from '$design/slab';
import { acrossOf, bake, upOf, type Pace, type SpringSpec } from '$design/spring';
import { REACH, type Moment } from './sea';

export interface Moving {
  readonly el: HTMLElement;
  /** Something that stretches. It is laid out where it comes to rest, so nothing is blurred there. */
  readonly box?: (moment: Moment) => Box;
  /** Something that keeps its size. */
  readonly pose?: (moment: Moment) => string;
  /** Moves along with the boat, also while nothing else does. */
  readonly sails?: boolean;
}

/** A boat that is somewhere else on the song goes there on this one. */
const SAIL: SpringSpec = { period: 420, ratio: 1 };
/** In px. Shorter ways are followed at once: a second has passed, or a hand holds the boat. */
const FAR = 40;

/** Moves the parts of one swell, always from wherever they are. */
export class SwellMotion {
  readonly #parts: readonly Moving[];
  readonly #w = new Track(0);
  readonly #h = new Track(0);
  readonly #lift = new Track(0);
  readonly #sailed = new Track(0);
  #at = 0;
  #bases = new Map<Moving, Box>();
  #running: Animation[] = [];
  #busy = false;

  constructor(parts: readonly Moving[]) {
    this.#parts = parts;
  }

  get target(): Size {
    return { w: this.#w.target, h: this.#h.target };
  }

  set(size: Size): void {
    this.#stop();
    this.#w.set(size.w);
    this.#h.set(size.h);
    this.#lay();
  }

  /** `keeps`: the pointer stays where it is, only the contents have another size. */
  morph(to: Size, pace: Pace, now = clock(), keeps = false): Animation[] {
    this.#stop();
    const w = this.#w.to(to.w, acrossOf(pace), now);
    const h = this.#h.to(to.h, upOf(pace), now);
    const lift = keeps ? null : this.#lift.to(0, { period: 260, ratio: 1 }, now);
    this.#lay();
    return this.#go(this.#parts, Math.max(w.settle(0.2), h.settle(0.2), lift?.settle(0.02) ?? 0), now);
  }

  /** The pointer is over this place, and the water there has risen this far. */
  follow(at: number, lift: number): void {
    if (this.#busy) return;
    // Over another island the water is calm here, and there is nothing to do.
    const own = at > -REACH && at < this.#w.target + REACH ? lift : 0;
    if (own === 0 && this.#lift.target === 0) return;
    this.#at = at;
    this.#lift.set(own);
    this.#pose(this.#parts);
  }

  /** Something other than the size is different: a neighbour left, or another thing swims here. */
  refresh(): void {
    if (!this.#busy) this.#lay();
  }

  sail(to: number): void {
    const now = clock();
    const far = Math.abs(to - this.#sailed.target) * this.#w.target > FAR;
    if (!far || this.#busy || reducedMotion() || this.#w.target === 0) {
      this.#sailed.set(to);
      if (!this.#busy) this.#pose(this.#parts.filter((part) => part.sails));
      return;
    }
    const spring = this.#sailed.to(to, SAIL, now);
    const parts = this.#parts.filter((part) => part.sails);
    this.#pose(parts);
    this.#go(parts, spring.settle(0.001), now);
  }

  #moment(now: number): Moment {
    const at = (track: Track) => track.at(now).position;
    return { w: at(this.#w), h: at(this.#h), at: this.#at, lift: at(this.#lift), sailed: at(this.#sailed) };
  }

  /** Where everything ends up. */
  get #rest(): Moment {
    return { ...this.target, at: this.#at, lift: this.#lift.target, sailed: this.#sailed.target };
  }

  #lay(): void {
    const calm = { ...this.#rest, lift: 0 };
    for (const part of this.#parts) {
      if (!part.box) continue;
      const box = part.box(calm);
      this.#bases.set(part, box);
      const { style } = part.el;
      style.left = `${box.l}px`;
      style.bottom = `${box.b}px`;
      style.width = `${box.w}px`;
      style.height = `${box.h}px`;
    }
    this.#pose(this.#parts);
  }

  #transform(part: Moving, moment: Moment): string {
    return part.box ? partTransform(part.box(moment), this.#bases.get(part)!, true) : part.pose!(moment);
  }

  #pose(parts: readonly Moving[]): void {
    const rest = this.#rest;
    for (const part of parts) if (!part.box || this.#bases.has(part)) part.el.style.transform = this.#transform(part, rest);
  }

  #go(parts: readonly Moving[], ms: number, now: number): Animation[] {
    if (ms === 0) return [];
    this.#busy = true;
    const moments = bake(ms, (t) => this.#moment(now + t));
    const running = parts.map((part) => play(part.el, moments.map((moment) => ({ transform: this.#transform(part, moment) })), { duration: ms }, now));
    this.#running = running;
    void Promise.all(running.map((animation) => animation.finished)).then(
      () => {
        if (this.#running !== running) return;
        this.#running = [];
        this.#busy = false;
        this.#pose(this.#parts);
      },
      () => {}, // Something else took over.
    );
    return running;
  }

  #stop(): void {
    for (const animation of this.#running) animation.cancel();
    this.#running = [];
    this.#busy = false;
  }
}
