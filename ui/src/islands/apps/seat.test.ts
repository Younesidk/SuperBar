import { describe, expect, it } from 'vitest';
import type { AppItem } from '$lib/contract/AppItem';
import { seatOf, seatText } from './seat';

const app = (...windows: Partial<AppItem['windows'][number]>[]): AppItem => ({
  key: 'a',
  name: 'Meridian',
  icon: null,
  pinned: true,
  badge: null,
  missing: false,
  hasFile: true,
  windows: windows.map((w, id) => ({ id, title: '', active: false, minimised: false, attention: false, ...w })),
});

describe('seat', () => {
  it('follows the windows', () => {
    expect(seatOf(app()).pose).toBe('closed');
    expect(seatOf(app({ minimised: true })).pose).toBe('running');
    expect(seatOf(app({}, { active: true })).pose).toBe('focused');
    expect(seatOf(app({ attention: true })).pose).toBe('attention');
  });
  it('is not warm while the user is already looking at the app', () => {
    expect(seatOf(app({ attention: true }, { active: true })).pose).toBe('focused');
  });
  it('splits for several windows and always shows which one is in front', () => {
    expect(seatOf(app({})).segments).toEqual([]);
    expect(seatOf(app({}, { active: true }, {})).segments.map((s) => s.active)).toEqual([false, true, false]);
    const many = seatOf(app({}, {}, {}, {}, {}, { active: true }));
    expect(many.segments.map((s) => s.active)).toEqual([false, false, false, true]);
  });
  it('has words for all of it', () => {
    expect(seatText(app())).toBe('Meridian, not running');
    expect(seatText(app({}, { active: true }))).toBe('Meridian, 2 windows, in front');
  });
});
