import type { AppItem } from '$lib/contract/AppItem';

/** How an app sits on the dock. The seat shows it; there are no dots. */
export type Pose = 'closed' | 'running' | 'focused' | 'attention';

export interface Seat {
  readonly pose: Pose;
  /** One per window, at most `MAX_SEGMENTS`. The front window's is marked. */
  readonly segments: readonly { readonly active: boolean }[];
}

/** More cannot be told apart at a glance. */
export const MAX_SEGMENTS = 4;

export function seatOf({ windows }: AppItem): Seat {
  const active = windows.findIndex((window) => window.active);
  const pose: Pose =
    windows.length === 0 ? 'closed' : active >= 0 ? 'focused' : windows.some((w) => w.attention) ? 'attention' : 'running';
  const count = Math.min(windows.length, MAX_SEGMENTS);
  const marked = Math.min(active, count - 1);
  return { pose, segments: count > 1 ? Array.from({ length: count }, (_, i) => ({ active: i === marked })) : [] };
}

/** What a screen reader says: "Meridian, 3 windows, in front". */
export function seatText(item: AppItem): string {
  const { pose } = seatOf(item);
  const count = item.windows.length;
  return [
    item.name,
    count === 0 ? 'not running' : count === 1 ? 'running' : `${count} windows`,
    pose === 'focused' && 'in front',
    pose === 'attention' && 'wants your attention',
    item.missing && 'the app was not found',
  ]
    .filter(Boolean)
    .join(', ');
}
