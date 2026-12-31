import { describe, expect, it } from 'vitest';
import { dateText, timeText, untilNext } from './clock.svelte';
import { durationText, positionAt, songTime } from './playback';

const evening = new Date(2026, 11, 31, 20, 47, 9);
const midnight = new Date(2026, 11, 31, 0, 5, 0);

describe('clock', () => {
  it('wakes just after the display changes', () => {
    expect(untilNext(60_000 * 7 + 59_990, 'minute')).toBe(15);
    expect(untilNext(60_000 * 7, 'minute')).toBe(60_005);
    expect(untilNext(1_250, 'second')).toBe(755);
  });
  it('writes the time the way the user does', () => {
    const style = { locale: 'en-GB', hour12: false, seconds: false };
    expect(timeText(evening, style)).toEqual({ time: '20:47', period: '' });
    expect(timeText(midnight, style).time).toBe('00:05');
    expect(timeText(evening, { ...style, seconds: true }).time).toBe('20:47:09');
    expect(timeText(evening, { locale: 'en-US', hour12: true, seconds: false })).toEqual({ time: '8:47', period: 'PM' });
    expect(timeText(midnight, { locale: 'en-US', hour12: true, seconds: false }).time).toBe('12:05');
  });
  it('survives a locale the browser does not know', () => {
    expect(timeText(evening, { locale: 'not a locale', hour12: false, seconds: false }).time).toBe('20:47');
    expect(dateText(evening, 'en-GB', 'long')).toBe('Thursday 31 December');
  });
});

describe('playback', () => {
  const line = { position: 100, duration: 252, measuredAt: 1_000_000, rate: 1 };
  it('counts on while playing and stands still while paused', () => {
    expect(positionAt(line, true, 1_010_000)).toBe(110);
    expect(positionAt(line, false, 1_010_000)).toBe(100);
    expect(positionAt({ ...line, rate: 2 }, true, 1_010_000)).toBe(120);
  });
  it('never leaves the song', () => {
    expect(positionAt(line, true, 9_000_000)).toBe(252);
    expect(positionAt(line, true, 0)).toBe(100);
  });
  it('formats lengths', () => {
    expect([songTime(0), songTime(187.9), songTime(3765)]).toEqual(['0:00', '3:07', '1:02:45']);
    expect([durationText(200), durationText(60), durationText(45), durationText(0)]).toEqual(['3 h 20 min', '1 h', '45 min', '0 min']);
  });
});
