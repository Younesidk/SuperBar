import { clock, play, Track } from '$design/motion';
import type { SpringSpec } from '$design/spring';
import type { Plane, Pt } from './stone';

const cross = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Less than this much area is not there. */
const NOTHING = 0.05;
/** A triangle thinner than this is not there either. The browser would send its far end astray between two steps. */
const SLIVER = 1.5;
/** Steps per second. More than for a box, because the shape of a plane changes and not only its place. */
const RATE = 240;
const round = (v: number) => Number(v.toFixed(5));
const apart = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const isSliver = ({ a, b, c, four }: Plane) => !four && Math.abs(cross(a, b, c)) < SLIVER * Math.max(apart(a, b), apart(b, c), apart(a, c));

/**
 * What turns one plane into another one: a triangle can become any other triangle by a transform alone. It turns about
 * the corner `a`. About a point further away the browser would not find a straight way from one step to the next.
 */
function between(from: Plane, to: Plane): string {
  const area = cross(from.a, from.b, from.c);
  if (Math.abs(area) < NOTHING || isSliver(to)) return 'scale(0)';
  const [ux, uy, vx, vy] = [from.b[0] - from.a[0], from.b[1] - from.a[1], from.c[0] - from.a[0], from.c[1] - from.a[1]];
  const [sx, sy, tx, ty] = [to.b[0] - to.a[0], to.b[1] - to.a[1], to.c[0] - to.a[0], to.c[1] - to.a[1]];
  const a = (sx * vy - tx * uy) / area;
  const c = (tx * ux - sx * vx) / area;
  const b = (sy * vy - ty * uy) / area;
  const d = (ty * ux - sy * vx) / area;
  // The page counts downwards.
  return `matrix(${[a, -b, -c, d, to.a[0] - from.a[0], from.a[1] - to.a[1]].map(round).join(', ')})`;
}

const drawsItself = ({ name }: Plane) => name.startsWith('ridge');

/** A ridge gets narrower and higher at the same time, so it is drawn as wide and as high as it ever is. */
function widest(from: Plane, to: Plane): Plane {
  const wide = Math.max(from.c[0] - from.a[0], to.c[0] - to.a[0]);
  const tall = Math.max(from.b[1] - from.a[1], to.b[1] - to.a[1]);
  const [x, y] = to.a;
  return { ...to, b: [x, y + tall], c: [x + wide, y + tall] };
}

/**
 * Moves the planes of one stone. `cut` says where they are for a handful of numbers, such as a width and a height, and
 * every number has its own spring. So a stone can change at any moment, from wherever it is.
 */
export class PlaneMotion<Values extends readonly number[]> {
  readonly #els: ReadonlyMap<string, HTMLElement>;
  readonly #cut: (values: Values) => readonly Plane[];
  readonly #tracks: Track[];
  #running: Animation[] = [];

  constructor(els: ReadonlyMap<string, HTMLElement>, cut: (values: Values) => readonly Plane[], start: Values) {
    this.#els = els;
    this.#cut = cut;
    this.#tracks = start.map((v) => new Track(v));
  }

  get moving(): boolean {
    return this.#running.some((animation) => animation.playState === 'running');
  }

  set(values: Values): void {
    this.#stop();
    for (const [i, track] of this.#tracks.entries()) track.set(values[i]!);
    for (const plane of this.#cut(values)) this.#lay(plane, plane);
  }

  to(values: Values, specs: readonly SpringSpec[], now = clock()): Animation[] {
    this.#stop();
    const springs = this.#tracks.map((track, i) => track.to(values[i]!, specs[i]!, now));
    const ms = Math.max(...springs.map((spring) => spring.settle(Math.abs(spring.to - spring.from) > 4 ? 0.2 : 0.002)));
    const at = (t: number) => this.#cut(springs.map((spring) => spring.at(t).position) as unknown as Values);
    const [first, last] = [at(0), this.#cut(values)];
    const count = Math.max(2, Math.ceil((ms * RATE) / 1000));
    const steps = Array.from({ length: count + 1 }, (_, i) => at((ms * i) / count));
    this.#running = last.flatMap((end, i) => {
      const el = this.#els.get(end.name);
      if (!el) return [];
      // It is drawn in its larger form, so that it never has to be blown up.
      const size = (plane: Plane) => Math.abs(cross(plane.a, plane.b, plane.c));
      const base = drawsItself(end) ? widest(first[i]!, end) : size(first[i]!) > size(end) ? first[i]! : end;
      this.#lay(base, end);
      return size(base) < NOTHING ? [] : [play(el, steps.map((planes) => ({ transform: between(base, planes[i]!) })), { duration: ms }, now)];
    });
    return this.#running;
  }

  /** The element has the shape of `base` and stands where `end` is. */
  #lay(base: Plane, end: Plane): void {
    const el = this.#els.get(end.name);
    if (!el) return;
    const { a, b, c, four } = base;
    const points: Pt[] = four ? [a, b, c, [a[0] + c[0] - b[0], a[1] + c[1] - b[1]]] : [a, b, c];
    const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
    const [l, top] = [Math.min(...xs), Math.max(...ys)];
    const { style } = el;
    style.left = `${round(l)}px`;
    style.bottom = `${round(Math.min(...ys))}px`;
    style.width = `${round(Math.max(...xs) - l)}px`;
    style.height = `${round(top - Math.min(...ys))}px`;
    style.transformOrigin = `${round(a[0] - l)}px ${round(top - a[1])}px`;
    style.transform = base === end ? '' : between(base, end);
    // The ridge draws itself.
    if (!drawsItself(end)) style.clipPath = `polygon(${points.map(([x, y]) => `${round(x - l)}px ${round(top - y)}px`).join(', ')})`;
  }

  #stop(): void {
    for (const animation of this.#running) animation.cancel();
    this.#running = [];
  }
}
