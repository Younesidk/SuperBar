import { clock, play, Track } from '$design/motion';
import { partTransform } from '$design/slab';
import { bake, type SpringSpec } from '$design/spring';
import type { Named } from './sheet';

/** The boxes that belong to these numbers at this time. */
export type Shape<K extends string> = (values: Readonly<Record<K, number>>, time: number) => readonly Named[];

/** Pieces that are thinner than this are not there. */
const NOTHING = 0.02;

/**
 * Moves the pieces of a tile, whose boxes follow from a few numbers. Each number has a spring. A piece is laid out where
 * it is going to be and gets there by its transform alone.
 */
export class Moving<K extends string> {
  readonly #tracks: Record<K, Track>;
  #els: ReadonlyMap<string, HTMLElement> = new Map();
  #shape: Shape<K> = () => [];
  #running: Animation[] = [];
  /** When all of them have arrived. */
  #end = 0;

  constructor(...keys: readonly K[]) {
    this.#tracks = Object.fromEntries(keys.map((key) => [key, new Track(0)])) as Record<K, Track>;
  }

  get target(): Record<K, number> {
    return this.#read((track) => track.target);
  }

  /** Where they are now. */
  at(now: number): Record<K, number> {
    return this.#read((track) => track.at(now).position);
  }

  /** What is to be moved, and how its boxes follow from the numbers. What is on its way goes on from where it is. */
  wear(els: ReadonlyMap<string, HTMLElement>, shape: Shape<K>): void {
    this.#els = els;
    this.#shape = shape;
    const now = clock();
    if (this.#end > now) this.#go(now);
    else this.#settle();
  }

  /** Everything where it belongs, at once. */
  set(values: Partial<Record<K, number>>): void {
    for (const key in values) this.#tracks[key].set(values[key]!);
    this.#settle();
  }

  /** A number without a spring is there at once. `least`: the shape changes for this long, whatever the numbers do. */
  to(values: Partial<Record<K, number | readonly [to: number, spec: SpringSpec]>>, now = clock(), least = 1): Animation[] {
    this.#end = Math.max(this.#end, now + least);
    for (const key in values) {
      const value = values[key]!;
      if (typeof value === 'number') {
        this.#tracks[key].set(value);
        continue;
      }
      const [to, spec] = value;
      this.#end = Math.max(this.#end, now + this.#tracks[key].to(to, spec, now).settle(0.2));
    }
    return this.#go(now);
  }

  #settle(): void {
    this.#stop();
    this.#end = 0;
    this.#layOut(this.#shape(this.target, Infinity));
  }

  #go(now: number): Animation[] {
    this.#stop();
    const ms = this.#end - now;
    const steps = bake(ms, (t) => this.#shape(this.#read((track) => track.at(now + t).position), now + t));
    const end = this.#shape(this.target, Infinity);
    // The browser lays things out in whole pixels, and what is missing there would grow with the piece. So one that ends
    // much smaller than it was is laid out as large as it gets on the way.
    const bases = end.map(({ name, box }, i) => {
      const most = (side: 'w' | 'h') => {
        const largest = Math.max(...steps.map((step) => step[i]!.box[side]));
        return largest > box[side] * 2 ? largest : box[side];
      };
      return most('w') === box.w && most('h') === box.h ? { name, box } : { name, box: { ...box, w: most('w'), h: most('h') } };
    });
    this.#layOut(bases, end);
    for (const [i, { name, box: base }] of bases.entries()) {
      const el = this.#els.get(name);
      if (!el || base.w <= NOTHING) continue;
      const frames = steps.map((step) => ({ transform: partTransform(step[i]!.box, base, true) }));
      if (frames.every((frame) => frame.transform === frames[0]!.transform)) continue;
      this.#running.push(play(el, frames, { duration: ms }, now));
    }
    return this.#running;
  }

  #read(of: (track: Track) => number): Record<K, number> {
    return Object.fromEntries(Object.entries<Track>(this.#tracks).map(([key, track]) => [key, of(track)])) as Record<K, number>;
  }

  #layOut(bases: readonly Named[], end = bases): void {
    for (const [i, { name, box }] of bases.entries()) {
      const el = this.#els.get(name);
      if (!el) continue;
      el.style.left = `${box.l}px`;
      el.style.bottom = `${box.b}px`;
      el.style.width = `${box.w}px`;
      el.style.height = `${box.h}px`;
      el.style.transform = end[i]!.box === box ? '' : partTransform(end[i]!.box, box, true);
    }
  }

  #stop(): void {
    for (const animation of this.#running) animation.cancel();
    this.#running = [];
  }
}
