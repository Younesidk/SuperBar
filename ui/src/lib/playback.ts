import type { Timeline } from './contract/Timeline';

/** Where the song is at `now` (ms since 1970). Rust reports a position only when something jumps. */
export function positionAt({ position, duration, measuredAt, rate }: Timeline, playing: boolean, now: number): number {
  const passed = playing ? Math.max(0, (now - measuredAt) / 1000) * rate : 0;
  return Math.min(duration, Math.max(0, position + passed));
}

/** `3:07`, or `1:02:45` for anything longer than an hour. */
export function songTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** "3 h 20 min", "45 min". */
export function durationText(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), Math.round(minutes % 60)];
  return [h > 0 && `${h} h`, (m > 0 || h === 0) && `${m} min`].filter(Boolean).join(' ');
}
