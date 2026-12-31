/** "640 MB", "1.2 GB", "16 GB". */
export function amount(megabytes: number, unit = true): string {
  if (unit && megabytes < 1000) return `${megabytes} MB`;
  const gigabytes = megabytes / 1024;
  return `${gigabytes >= 10 ? Math.round(gigabytes) : gigabytes.toFixed(1)}${unit ? ' GB' : ''}`;
}

/** The last `count` readings as one path of columns, in a box `count` wide and 100 high. The newest is on the right. */
export function skyline(history: readonly number[], count: number, gap = 0.24): string {
  const shown = history.slice(-count);
  // What was not measured yet is a low line, and so is an idle PC: an empty seat would look broken.
  const all = [...Array<number>(count - shown.length).fill(0), ...shown];
  return all.map((value, i) => `M${i} 100V${100 - Math.max(4, value)}h${1 - gap}V100z`).join('');
}

/** Worth a warning: memory nearly full, or a processor that has been flat out for a while. */
export const strained = (memory: number, history: readonly number[]): boolean =>
  memory >= 92 || (history.length >= 8 && history.slice(-8).every((value) => value >= 95));
