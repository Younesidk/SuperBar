import type { Size } from '$design/layout';
import { clock, play, Track } from '$design/motion';
import type { Box } from '$design/slab';
import { bake, type Spring, type SpringSpec } from '$design/spring';

/** One stone, and where it is. `size` is what a drawing measures by itself: it is moved and stretched, never laid out again. */
export interface Stone {
  readonly box: Box;
  readonly size?: Size;
}
export type Stones = Readonly<Record<string, Stone>>;

/** How something gets from here to there: one curve, or a value for every moment. */
interface Way<K extends string> {
  readonly from: Record<K, number>;
  readonly easing: string | null;
  readonly at: (t: number) => Record<K, number>;
}
/** What is under way: for how long, and every number at every moment of it. */
export interface Course<K extends string> {
  readonly ms: number;
  readonly now: number;
  readonly at: (t: number) => Record<K, number>;
}

/**
 * Moves a building, whose stones follow from a few numbers. Each number has a spring. A stone is laid out where it is
 * going to be and gets there by its transform alone, from wherever it is.
 *
 * `up` are the numbers that lift and stretch a stone upwards, the others move it sideways. Where all numbers of a
 * direction follow one curve, and the plan is `straight`, two keyframes and that curve say everything. It is the curve
 * the islands themselves move on, so nothing comes apart in between.
 */
export class Moving<K extends string> {
  readonly #tracks: Record<K, Track>;
  readonly #up: readonly K[];
  readonly #straight: boolean;
  #els: ReadonlyMap<string, HTMLElement> = new Map();
  #plan: (values: Record<K, number>) => Stones = () => ({});
  #running: Animation[] = [];
  #until = 0;
  #across: Way<K> | null = null;

  constructor(keys: readonly K[], up: readonly K[], straight = true) {
    this.#tracks = Object.fromEntries(keys.map((key) => [key, new Track(0)])) as Record<K, Track>;
    this.#up = up;
    this.#straight = straight;
  }

  get target(): Record<K, number> {
    return this.#read((track) => track.target);
  }

  wear(els: ReadonlyMap<string, HTMLElement>, plan: (values: Record<K, number>) => Stones): void {
    this.#els = els;
    this.#plan = plan;
  }

  set(values: Partial<Record<K, number>>): void {
    for (const key in values) this.#tracks[key].set(values[key]!);
    this.settle();
  }

  /** Everything where it belongs, at once. */
  settle(): void {
    this.#stop();
    this.#until = 0;
    const end = this.#plan(this.target);
    for (const [name, el] of this.#els) if (end[name]) lay(el, end[name], baseOf(end[name]));
  }

  /** Stones that came late join in what is under way. */
  join(now = clock()): void {
    if (now >= this.#until) return this.settle();
    const { at } = this.course(now);
    const way = { from: at(0), easing: null, at };
    this.#run(this.#until - now, now, way, way);
  }

  course(now = clock()): Course<K> {
    return { ms: Math.max(0, this.#until - now), now, at: (t) => this.#read((track) => track.at(now + t).position) };
  }

  to(values: Record<K, readonly [to: number, spec: SpringSpec]>, now = clock()): Course<K> {
    const from = this.course(now).at(0);
    const springs = Object.fromEntries(
      Object.entries<readonly [number, SpringSpec]>(values).map(([key, [to, spec]]) => [key, this.#tracks[key as K].to(to, spec, now)]),
    ) as Record<K, Spring>;
    const ms = Math.max(1, ...Object.values<Spring>(springs).map((spring) => spring.settle(0.2)));
    this.#until = now + ms;
    const course = this.course(now);
    const keys = Object.keys(springs) as K[];
    const way = (of: readonly K[]): Way<K> | null => {
      const busy = of.map((key) => springs[key]).filter((spring) => spring.from !== spring.to || spring.velocity !== 0);
      if (busy.length === 0) return null;
      const lead = busy.reduce((a, b) => (Math.abs(b.to - b.from) > Math.abs(a.to - a.from) ? b : a));
      const one = this.#straight && Number.isFinite(lead.pace) && busy.every((spring) => spring.spec.period === lead.spec.period && Math.abs(spring.pace - lead.pace) < 1e-5);
      return { from, easing: one ? lead.easing(ms) : null, at: course.at };
    };
    this.#run(ms, now, way(keys.filter((key) => !this.#up.includes(key))), way(this.#up));
    return course;
  }

  /** Something that is no stone goes along sideways, until the next movement. Call it after `to`. */
  slide(el: HTMLElement, x: (values: Record<K, number>) => number): void {
    if (!this.#across) return;
    const now = clock();
    const { ms } = this.course(now);
    this.#play(el, this.#across, ms, now, (values) => ({ translate: `${x(values).toFixed(3)}px 0px` }));
  }

  #run(ms: number, now: number, across: Way<K> | null, up: Way<K> | null): void {
    this.#stop();
    this.#across = across;
    const end = this.#plan(this.target);
    // Where a direction is not one curve, every stone is asked for every moment of it. Once is enough for all of them.
    const known = new Map<Way<K>, Stones[]>();
    const stonesOf = (way: Way<K>) => {
      let steps = known.get(way);
      if (!steps) known.set(way, (steps = way.easing ? [this.#plan(way.from), end] : bake(ms, (t) => this.#plan(way.at(t)))));
      return steps;
    };
    const ways = [across && ([across, sideways] as const), up && ([up, upwards] as const)].filter((way) => way !== null);
    for (const [name, el] of this.#els) {
      const stone = end[name];
      if (!stone) continue;
      const path = ways.map(([way, frame]) => ({ way, frame, boxes: stonesOf(way).map((step) => step[name]!.box) }));
      // The browser lays things out in whole pixels, and what is missing there would grow with the stone. So one that
      // ends much smaller than it was is laid out as large as it gets on the way.
      const most = (side: 'w' | 'h') => {
        const largest = Math.max(stone.box[side], ...path.flatMap(({ boxes }) => boxes.map((box) => box[side])));
        return largest > stone.box[side] * 2 ? largest : stone.box[side];
      };
      const base = stone.size ? baseOf(stone) : { ...stone.box, w: most('w'), h: most('h') };
      lay(el, stone, base);
      if (base.w <= 0 || base.h <= 0) continue;
      for (const { way, frame, boxes } of path) {
        const frames = boxes.map((box) => frame(box, base));
        const [first] = frames;
        if (frames.every((other) => JSON.stringify(other) === JSON.stringify(first))) continue;
        this.#running.push(play(el, frames, { duration: ms, easing: way.easing ?? 'linear' }, now));
      }
    }
  }

  #play(el: HTMLElement, way: Way<K>, ms: number, now: number, frame: (values: Record<K, number>) => Keyframe): void {
    const frames = way.easing ? [frame(way.from), frame(this.target)] : bake(ms, (t) => frame(way.at(t)));
    this.#running.push(play(el, frames, { duration: ms, easing: way.easing ?? 'linear' }, now));
  }

  #read(of: (track: Track) => number): Record<K, number> {
    return Object.fromEntries(Object.entries<Track>(this.#tracks).map(([key, track]) => [key, of(track)])) as Record<K, number>;
  }

  #stop(): void {
    for (const animation of this.#running) animation.cancel();
    this.#running = [];
  }
}

const baseOf = ({ box, size }: Stone): Box => (size ? { l: 0, b: 0, ...size } : box);
const round = (v: number) => Number(v.toFixed(5));
const share = (part: number, whole: number) => (whole === 0 ? 1 : round(part / whole));

const sideways = (box: Box, base: Box) => ({ translate: `${round(box.l - base.l)}px 0px`, scale: `${share(box.w, base.w)} 1` });
const upwards = (box: Box, base: Box) => ({ transform: `translateY(${round(base.b - box.b)}px) scaleY(${share(box.h, base.h)})` });

/** `base` is where it is laid out, and the transform takes it from there to its box. */
function lay(el: HTMLElement, { box }: Stone, base: Box): void {
  const { style } = el;
  style.left = `${base.l}px`;
  style.bottom = `${base.b}px`;
  style.width = `${Math.max(0, base.w)}px`;
  style.height = `${Math.max(0, base.h)}px`;
  style.translate = base.l === box.l ? '' : `${round(box.l - base.l)}px`;
  style.scale = base.w === box.w ? '' : `${share(box.w, base.w)} 1`;
  style.transform = base.b === box.b && base.h === box.h ? '' : upwards(box, base).transform;
}
