const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;

/** How long ago, as people say it. */
export function agoText(then: number, now: number): string {
  const past = Math.max(0, now - then);
  if (past < MINUTE) return 'just now';
  if (past < HOUR) return count(Math.floor(past / MINUTE), 'minute');
  const day = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  // Rounded, because a day in spring has 23 hours.
  const days = Math.round((day(now) - day(then)) / (24 * HOUR));
  if (days === 0) return count(Math.floor(past / HOUR), 'hour');
  if (days === 1) return 'yesterday';
  if (days < 7) return count(days, 'day');
  return `on ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' }).format(then)}`;
}
