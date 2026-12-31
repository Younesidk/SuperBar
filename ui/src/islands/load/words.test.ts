import { expect, test } from 'vitest';
import { amount, skyline, strained } from './words';

test('amounts read like people say them', () => {
  expect([640, 1229, 10_650, 16_384].map((mb) => amount(mb))).toEqual(['640 MB', '1.2 GB', '10 GB', '16 GB']);
  expect(amount(4300, false)).toBe('4.2');
});

test('the newest reading stands on the right', () => {
  expect(skyline([50, 10], 4, 0)).toBe('M0 100V96h1V100zM1 100V96h1V100zM2 100V50h1V100zM3 100V90h1V100z');
  expect(skyline([1, 2, 30], 2, 0)).toBe('M0 100V96h1V100zM1 100V70h1V100z');
  expect(skyline([], 2, 0)).toBe('M0 100V96h1V100zM1 100V96h1V100z');
});

test('one busy moment is no reason to warn', () => {
  expect(strained(60, [100, 100, 100])).toBe(false);
  expect(strained(60, Array(8).fill(99))).toBe(true);
  expect(strained(93, [])).toBe(true);
});
