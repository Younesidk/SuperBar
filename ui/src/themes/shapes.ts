import type { Corners } from '$design/slab';
import type { Point } from './contract';

/** Points for outlines. x runs to the right, y up from the edge of the screen. */

export interface Frame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Enough points on a quarter of a circle that nobody sees them. */
const ARC = 6;

/** A sheet with round or cut corners, from the bottom left upwards. The same `Corners` a slab is made of. */
export function sheet({ x, y, w, h }: Frame, [tl, tr, br, bl]: Corners): Point[] {
  const corner = (cx: number, cy: number, c: Corners[number], from: number): Point[] => {
    if (c.rx === 0 || c.ry === 0) return [{ x: cx, y: cy }];
    const steps = c.shape === 'bevel' ? 1 : ARC;
    return Array.from({ length: steps + 1 }, (_, i) => {
      const a = from - (i / steps) * (Math.PI / 2);
      return { x: cx + c.rx * Math.cos(a), y: cy + c.ry * Math.sin(a) };
    });
  };
  return [
    ...corner(x + bl.rx, y + bl.ry, bl, Math.PI * 1.5),
    ...corner(x + tl.rx, y + h - tl.ry, tl, Math.PI),
    ...corner(x + w - tr.rx, y + h - tr.ry, tr, Math.PI / 2),
    ...corner(x + w - br.rx, y + br.ry, br, 0),
  ];
}

export function ellipse({ x, y, w, h }: Frame, steps = 28): Point[] {
  return Array.from({ length: steps }, (_, i) => {
    const a = -(i / steps) * Math.PI * 2;
    return { x: x + (w / 2) * (1 + Math.cos(a)), y: y + (h / 2) * (1 + Math.sin(a)) };
  });
}

/** A curve through `at(0)` to `at(1)`. */
export const curve = (at: (t: number) => Point, steps = 16): Point[] => Array.from({ length: steps + 1 }, (_, i) => at(i / steps));

/** The same number for the same name, from 0 to 1: for things that differ from app to app and stay as they are. */
export function chance(name: string, salt = 0): number {
  let hash = 2166136261 ^ salt;
  for (const letter of name) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0x5bd1e995);
  return ((hash ^ (hash >>> 15)) >>> 0) / 4294967296;
}
