import { clock, play, Track } from './motion';
import { acrossOf, bake, upOf, type Pace, type Spring } from './spring';
import type { Size } from './layout';

/**
 * The slab is the surface of an island. It changes size without distorting its corners.
 *
 * It is a union of opaque pieces of one colour: four corner tiles that only move, and three bars
 * that only stretch. The pieces overlap by a pixel, so there are no seams. Because a tile is an
 * ordinary element, a corner can be round, elliptical or cut, and each corner can be different.
 *
 *      tl ┌───────────┐ tr        left, right   between the tiles
 *         │  centre   │           centre        between left and right, full height
 *      bl └───────────┘ br        shine         one pixel of light along the top
 *
 * Everything hangs off the bottom-left corner, which stays put while the slab grows.
 */

export interface Corner {
  /** Horizontal and vertical reach in px. */
  readonly rx: number;
  readonly ry: number;
  /** `bevel` cuts the corner straight. Defaults to `round`. */
  readonly shape?: 'round' | 'bevel';
}

/** Top left, top right, bottom right, bottom left: the CSS order. */
export type Corners = readonly [Corner, Corner, Corner, Corner];

/** A box measured from the slab's bottom-left corner, y up. */
export interface Box {
  readonly l: number;
  readonly b: number;
  readonly w: number;
  readonly h: number;
}

export type CornerName = 'tl' | 'tr' | 'br' | 'bl';

export interface SlabPart {
  readonly name: string;
  /** Set on a tile: the corner of the slab it draws. */
  readonly corner?: CornerName;
  readonly box: (size: Size) => Box;
}

/** `corners(18)`, or four values in CSS order, each a number or `[rx, ry]`. */
export function corners(...values: (number | readonly [number, number] | Corner)[]): Corners {
  const all = values.map((v): Corner => {
    if (typeof v === 'number') return { rx: v, ry: v };
    if ('rx' in v) return v;
    return { rx: v[0], ry: v[1] };
  });
  const [tl, tr = tl, br = tl, bl = tr] = all;
  if (!tl || !tr || !br || !bl) throw new Error('corners() needs at least one value');
  return [tl, tr, br, bl];
}

export const cut = (size: number): Corner => ({ rx: size, ry: size, shape: 'bevel' });

/** The smallest slab these corners allow. */
export function minSize([tl, tr, br, bl]: Corners): Size {
  return {
    w: Math.max(tl.rx, bl.rx) + Math.max(tr.rx, br.rx) + 2,
    h: Math.max(tl.ry + bl.ry, tr.ry + br.ry),
  };
}

const LAP = 1;

export function slabParts([tl, tr, br, bl]: Corners): SlabPart[] {
  const left = Math.max(tl.rx, bl.rx);
  const right = Math.max(tr.rx, br.rx);
  return [
    { name: 'left', box: ({ h }) => ({ l: 0, b: bl.ry, w: left + LAP, h: Math.max(0, h - tl.ry - bl.ry) }) },
    { name: 'right', box: ({ w, h }) => ({ l: w - right - LAP, b: br.ry, w: right + LAP, h: Math.max(0, h - tr.ry - br.ry) }) },
    { name: 'centre', box: ({ w, h }) => ({ l: left, b: 0, w: w - left - right, h }) },
    { name: 'tl', corner: 'tl', box: ({ h }) => ({ l: 0, b: h - tl.ry - LAP, w: left + LAP, h: tl.ry + LAP }) },
    { name: 'tr', corner: 'tr', box: ({ w, h }) => ({ l: w - right - LAP, b: h - tr.ry - LAP, w: right + LAP, h: tr.ry + LAP }) },
    { name: 'br', corner: 'br', box: ({ w }) => ({ l: w - right - LAP, b: 0, w: right + LAP, h: br.ry + LAP }) },
    { name: 'bl', corner: 'bl', box: () => ({ l: 0, b: 0, w: left + LAP, h: bl.ry + LAP }) },
    // Exactly between the tiles, which draw their own light: two layers of it would show.
    { name: 'shine', box: ({ w, h }) => ({ l: left + LAP, b: h - 1, w: w - left - right - 2 * LAP, h: 1 }) },
  ];
}

/**
 * A second sheet with the same outline, shifted by `dx`, `dy` (y up), to go behind the slab.
 * Its parts are called `sheet-left`, `sheet-tl` and so on; they share the class `.sheet`.
 */
export const sheetParts = (shape: Corners, dx: number, dy: number): SlabPart[] =>
  slabParts(shape)
    .filter((part) => part.name !== 'shine')
    .map((part) => ({
      name: `sheet-${part.name}`,
      corner: part.corner,
      box: (size) => {
        const { l, b, w, h } = part.box(size);
        return { l: l + dx, b: b + dy, w, h };
      },
    }));

/**
 * The transform that makes a part laid out as `base` look like `box`. Origin: bottom left.
 * `full` always writes the scale, so that two of them interpolate number by number.
 */
export function partTransform(box: Box, base: Box, full = false): string {
  const x = box.l - base.l;
  const y = base.b - box.b;
  const sx = base.w === 0 ? 1 : box.w / base.w;
  const sy = base.h === 0 ? 1 : box.h / base.h;
  const round = (v: number) => Number(v.toFixed(5));
  const move = `translate(${round(x)}px, ${round(y)}px)`;
  return !full && sx === 1 && sy === 1 ? move : `${move} scale(${round(sx)}, ${round(sy)})`;
}

export interface SlabElements {
  readonly parts: readonly { readonly el: HTMLElement; readonly part: SlabPart }[];
  /** Two shadows, each laid out for one end of the morph, so neither end is ever distorted. */
  readonly shadows: readonly [HTMLElement, HTMLElement];
}

const same = (a: Spring, b: Spring) => a.spec.period === b.spec.period && a.spec.ratio === b.spec.ratio;
const whole = (size: Size): Box => ({ l: 0, b: 0, w: size.w, h: size.h });

/** Moves the elements of one slab. */
export class SlabMotion {
  readonly #els: SlabElements;
  readonly #w = new Track(0);
  readonly #h = new Track(0);
  #target: Size = { w: 0, h: 0 };
  #front = 0;
  #shadowSize: [Size, Size] = [{ w: 0, h: 0 }, { w: 0, h: 0 }];
  #running: Animation[] = [];

  readonly #least: Size;

  /** `least` is the smallest size the corners allow, from `minSize`. */
  constructor(elements: SlabElements, least: Size = { w: 0, h: 0 }) {
    this.#els = elements;
    this.#least = least;
  }

  get target(): Size {
    return this.#target;
  }

  /** The size on screen at this moment. */
  size(now = clock()): Size {
    return { w: this.#w.at(now).position, h: this.#h.at(now).position };
  }

  /** Jumps to a size. */
  set(size: Size): void {
    if (size.w < this.#least.w || size.h < this.#least.h)
      console.warn(`Slab of ${size.w} x ${size.h} is smaller than its corners allow (${this.#least.w} x ${this.#least.h})`);
    this.#stop();
    this.#w.set(size.w);
    this.#h.set(size.h);
    this.#layOut(size);
    this.#shadowSize = [size, size];
    for (const [i, el] of this.#els.shadows.entries()) {
      place(el, whole(size));
      el.style.opacity = i === this.#front ? '1' : '0';
    }
  }

  /** Springs to a size, from wherever the slab is now and as fast as it is moving. */
  morph(to: Size, pace: Pace, now = clock()): Animation[] {
    const back = 1 - this.#front;
    // Only an interrupted morph has opacities worth reading, and reading them costs a style pass.
    const busy = this.#running.some((animation) => animation.playState !== 'finished');
    const opacity = this.#els.shadows.map((el, i) =>
      busy ? Number(getComputedStyle(el).opacity) : i === this.#front ? 1 : 0,
    );
    this.#stop();
    const w = this.#w.to(to.w, acrossOf(pace), now);
    const h = this.#h.to(to.h, upOf(pace), now);
    const ms = Math.max(w.settle(0.2), h.settle(0.2));
    const size = (t: number): Size => ({ w: w.at(t).position, h: h.at(t).position });
    this.#layOut(to);

    // Every transform is a straight line in width and height. When both follow the same curve, two
    // keyframes and one easing describe the whole motion; otherwise it has to be sampled.
    const still = (s: Spring) => s.from === s.to && s.velocity === 0;
    const lead = still(w) ? h : w;
    const together = Number.isFinite(lead.pace) && (still(w) || still(h) || (same(w, h) && Math.abs(w.pace - h.pace) < 1e-6));
    const move = (el: HTMLElement, box: (size: Size) => Box, base: Box): Animation => {
      const transform = (t: number) => partTransform(box(size(t)), base, true);
      return together
        ? play(el, [{ transform: transform(0) }, { transform: partTransform(box(to), base, true) }], { duration: ms, easing: lead.easing(ms) }, now)
        : play(el, bake(ms, (t) => ({ transform: transform(t) })), { duration: ms }, now);
    };

    this.#running = this.#els.parts.map(({ el, part }) => move(el, part.box, part.box(to)));

    // The shadow laid out for the target size fades in as the other one leaves.
    const laid = this.#shadowSize[this.#front]!;
    if (laid.w !== to.w || laid.h !== to.h) {
      this.#shadowSize[back] = to;
      place(this.#els.shadows[back]!, whole(to));
      this.#front = back;
    }
    for (const [i, el] of this.#els.shadows.entries()) {
      const end = i === this.#front ? 1 : 0;
      el.style.opacity = String(end);
      this.#running.push(
        move(el, whole, whole(this.#shadowSize[i]!)),
        play(el, [{ opacity: opacity[i]! }, { opacity: end }], { duration: ms * 0.6 }, now),
      );
    }
    return this.#running;
  }

  #layOut(size: Size): void {
    this.#target = size;
    for (const { el, part } of this.#els.parts) place(el, part.box(size));
  }

  #stop(): void {
    for (const animation of this.#running) animation.cancel();
    this.#running = [];
  }
}

function place(el: HTMLElement, box: Box): void {
  el.style.left = `${box.l}px`;
  el.style.bottom = `${box.b}px`;
  el.style.width = `${Math.max(0, box.w)}px`;
  el.style.height = `${Math.max(0, box.h)}px`;
}
