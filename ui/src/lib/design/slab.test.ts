import { describe, expect, it } from 'vitest';
import { corners, cut, minSize, partTransform, slabParts, type Corners } from './slab';

const shapes: [string, Corners][] = [
  ['even', corners(18)],
  ['pebble', corners([34, 30], [26, 24], [32, 28], [24, 22])],
  ['one cut corner', corners(5, cut(16), 5, 5)],
];

/** Is the point inside the slab, by the definition of a box with four corners? */
function inside([tl, tr, br, bl]: Corners, w: number, h: number, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x > w || y > h) return false;
  for (const [corner, dx, dy] of [
    [tl, x, h - y], [tr, w - x, h - y], [br, w - x, y], [bl, x, y],
  ] as const) {
    if (dx >= corner.rx || dy >= corner.ry) continue;
    const u = 1 - dx / corner.rx;
    const v = 1 - dy / corner.ry;
    if (corner.shape === 'bevel' ? u + v > 1 : u * u + v * v > 1) return false;
  }
  return true;
}

describe.each(shapes)('slab with %s corners', (_, shape) => {
  const names = ['tl', 'tr', 'br', 'bl'];
  const parts = slabParts(shape).filter((part) => part.name !== 'shine');

  it('covers exactly the shape, at every size of a morph', () => {
    for (const [w, h] of [[280, 56], [301.5, 121.25], [372, 430]] as const) {
      for (let x = 0.5; x < w; x += 3)
        for (let y = 0.5; y < h; y += 3) {
          const covered = parts.some((part) => {
            const box = part.box({ w, h });
            const px = x - box.l;
            const py = y - box.b;
            if (px < 0 || py < 0 || px > box.w || py > box.h) return false;
            const i = names.indexOf(part.name);
            if (i < 0) return true;
            const only = shape.map((c, j) => (j === i ? c : { rx: 0, ry: 0 })) as unknown as Corners;
            return inside(only, box.w, box.h, px, py);
          });
          expect(covered, `${x},${y} at ${w}x${h}`).toBe(inside(shape, w, h, x, y));
        }
    }
  });

  it('never stretches a corner', () => {
    for (const part of slabParts(shape).filter((p) => names.includes(p.name))) {
      const from = part.box({ w: 280, h: 56 });
      const to = part.box({ w: 372, h: 430 });
      expect([from.w, from.h]).toEqual([to.w, to.h]);
      expect(partTransform(from, to)).not.toContain('scale');
    }
  });
});

it('knows the smallest size its corners allow', () => {
  expect(minSize(corners([34, 30], [26, 24], [32, 28], [24, 22]))).toEqual({ w: 68, h: 52 });
});

it('reads corners in CSS order', () => {
  const c = corners(1, 2, 3);
  expect(c.map((x) => x.rx)).toEqual([1, 2, 3, 2]);
});
