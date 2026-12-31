import { describe, expect, it } from 'vitest';
import { inGrid, inList, type Cell } from './sort.svelte';

const grid: Cell[] = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, x: (i % 3) * 110, y: Math.floor(i / 3) * 90, w: 100, h: 80 }));
const list: Cell[] = [
  { id: 'a', x: 0, y: 20, w: 300, h: 100 },
  { id: 'b', x: 0, y: 130, w: 300, h: 260 },
  { id: 'c', x: 0, y: 400, w: 300, h: 100 },
];

describe('inGrid', () => {
  it('leaves everything alone until another place is nearer', () => {
    expect(inGrid(grid, 'a', 50, 0).join('')).toBe('abcde');
    expect(inGrid(grid, 'a', 60, 0).join('')).toBe('bacde');
  });

  it('moves between rows', () => {
    expect(inGrid(grid, 'a', 105, 85).join('')).toBe('bcdea');
    expect(inGrid(grid, 'e', 0, 0).join('')).toBe('eabcd');
  });

  it('goes to the end when it is let go far below', () => {
    expect(inGrid(grid, 'b', 120, 900).join('')).toBe('acdeb');
  });

  it('ignores something that is gone', () => {
    expect(inGrid(grid, 'x', 0, 0).join('')).toBe('abcde');
  });
});

describe('inList', () => {
  it('trades places once half of a neighbour is covered, however tall it is', () => {
    expect(inList(list, 'a', 0, 140).join('')).toBe('abc');
    expect(inList(list, 'a', 0, 165).join('')).toBe('bac');
    expect(inList(list, 'c', 0, 100).join('')).toBe('acb');
    expect(inList(list, 'c', 0, 40).join('')).toBe('cab');
  });
});
