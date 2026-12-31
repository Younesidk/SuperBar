import { describe, expect, it } from 'vitest';
import { edges, reorder, step } from './reorder';

const row = [
  { id: 'apps', w: 500 },
  { id: 'music', w: 200 },
  { id: 'battery', w: 80 },
  { id: 'system', w: 220 },
];
const GAP = 10;
const ids = (slots: readonly { id: string }[]) => slots.map((slot) => slot.id).join(' ');
const start = edges(row, GAP);

describe('reorder', () => {
  it('changes nothing until a neighbour is half covered', () => {
    const x = start.get('music')!;
    expect(ids(reorder(row, 'music', x, GAP))).toBe(ids(row));
    expect(ids(reorder(row, 'music', x + 50, GAP))).toBe(ids(row));
    expect(ids(reorder(row, 'music', x + 51, GAP))).toBe('apps battery music system');
  });
  it('passes several at once when the hand is fast', () => {
    expect(ids(reorder(row, 'apps', 900, GAP))).toBe('music battery system apps');
    expect(ids(reorder(row, 'system', -40, GAP))).toBe('system apps music battery');
  });
  it('does not flicker: the new order is stable at the same place', () => {
    for (let x = -100; x < 1100; x += 7) {
      for (const { id } of row) {
        const once = reorder(row, id, x, GAP);
        expect(ids(reorder(once, id, x, GAP))).toBe(ids(once));
      }
    }
  });
  it('never loses or doubles anything', () => {
    for (let x = -100; x < 1100; x += 13) expect(ids(reorder(row, 'battery', x, GAP)).split(' ').sort()).toEqual(['apps', 'battery', 'music', 'system']);
    expect(ids(reorder(row, 'unknown', 0, GAP))).toBe(ids(row));
  });
  it('moves one place with the keyboard and stops at the ends', () => {
    expect(ids(step(row, 'music', -1))).toBe('music apps battery system');
    expect(ids(step(row, 'apps', -1))).toBe(ids(row));
    expect(ids(step(row, 'system', 1))).toBe(ids(row));
  });
});
