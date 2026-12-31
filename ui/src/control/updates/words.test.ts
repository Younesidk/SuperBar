import { describe, expect, it } from 'vitest';
import { agoText } from './words';

const now = new Date(2026, 4, 20, 15, 30).getTime();
const at = (...date: [number, number, number, number?]) => agoText(new Date(2026, ...date).getTime(), now);

describe('agoText', () => {
  it('counts minutes, then hours, then days', () => {
    expect(agoText(now - 20_000, now)).toBe('just now');
    expect(agoText(now - 60_000, now)).toBe('1 minute ago');
    expect(at(4, 20, 14, 48)).toBe('42 minutes ago');
    expect(at(4, 20, 9, 0)).toBe('6 hours ago');
    expect(at(4, 19, 23, 0)).toBe('yesterday');
    expect(at(4, 17, 9, 0)).toBe('3 days ago');
    expect(at(3, 2, 9, 0)).toBe('on 2 April');
  });

  it('survives a clock that was set back', () => {
    expect(agoText(now + 60_000, now)).toBe('just now');
  });
});
