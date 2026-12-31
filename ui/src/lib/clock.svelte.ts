/**
 * The time of day, awake only when the display changes: once a minute, or once a second with seconds on.
 * `paused` stops it completely; it is right again the moment it goes on.
 */
export class Clock {
  now = $state.raw(new Date());
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** Call from an `$effect`. Returns the function that stops it. */
  run(step: 'second' | 'minute'): () => void {
    const tick = () => {
      // Reading `this.now` here would make the calling effect depend on what it sets.
      const now = new Date();
      this.now = now;
      this.#timer = setTimeout(tick, untilNext(now.getTime(), step));
    };
    tick();
    return () => clearTimeout(this.#timer);
  }
}

/** Milliseconds until the next second or minute starts. A little late on purpose: early would show the old time. */
export function untilNext(ms: number, step: 'second' | 'minute'): number {
  const length = step === 'second' ? 1000 : 60_000;
  return length - (ms % length) + 5;
}

export interface TimeStyle {
  readonly locale: string;
  readonly hour12: boolean;
  readonly seconds: boolean;
}

/** `20:47`, or `8:47` with `pm` apart, so the figures can stand alone. */
export function timeText(date: Date, { locale, hour12, seconds }: TimeStyle): { time: string; period: string } {
  const parts = new Intl.DateTimeFormat(safeLocale(locale), {
    hour: hour12 ? 'numeric' : '2-digit',
    minute: '2-digit',
    second: seconds ? '2-digit' : undefined,
    // `hour12: false` alone gives "24:05" in some locales.
    hourCycle: hour12 ? 'h12' : 'h23',
  }).formatToParts(date);
  const period = parts.find((part) => part.type === 'dayPeriod')?.value ?? '';
  const time = parts
    .filter((part) => part.type !== 'dayPeriod')
    .map((part) => part.value)
    .join('')
    .trim();
  return { time, period };
}

export function dateText(date: Date, locale: string, style: 'short' | 'long'): string {
  return new Intl.DateTimeFormat(
    safeLocale(locale),
    style === 'short' ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'long', day: 'numeric', month: 'long' },
  ).format(date);
}

/** Windows knows a few locales that browsers do not. */
function safeLocale(locale: string): string | undefined {
  try {
    return Intl.getCanonicalLocales(locale)[0];
  } catch {
    return undefined;
  }
}
