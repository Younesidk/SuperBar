import type { IconName } from '$design/icons';
import { volumeIcon, wifiIcon } from '$design/icons';
import type { AudioOutput } from '$lib/contract/AudioOutput';
import type { Network } from '$lib/contract/Network';
import type { Power } from '$lib/contract/Power';
import type { Volume } from '$lib/contract/Volume';
import { durationText } from '$lib/playback';

export function networkIcon({ kind, bars, internet }: Network): IconName {
  if (kind === 'offline') return 'no-internet';
  if (!internet) return 'no-internet';
  return kind === 'wifi' || kind === 'cellular' ? wifiIcon((bars ?? 4) / 4) : 'ethernet';
}

/** What to say in words at rest: only when something is wrong. */
export function networkTrouble({ kind, internet }: Network): string | null {
  return kind === 'offline' ? 'Offline' : internet ? null : 'No internet';
}

export function networkText({ kind, name, internet, vpn }: Network): string {
  if (kind === 'offline') return 'Not connected';
  if (!internet) return 'No internet';
  if (vpn) return `${name ?? 'Connected'}, through ${vpn}`;
  return name ?? 'Connected';
}

export const soundIcon = (volume: Volume): IconName => volumeIcon(volume.level / 100, volume.muted);

export const outputIcon: Record<AudioOutput['kind'], IconName> = {
  speakers: 'speaker',
  headphones: 'headphones',
  display: 'monitor',
  other: 'device',
};

export function powerText({ charging, pluggedIn, level, saver, minutesLeft }: Power): string {
  if (charging) return minutesLeft === null ? 'Charging' : `Full in ${durationText(minutesLeft)}`;
  if (pluggedIn) return level >= 99 ? 'Full' : 'Plugged in';
  const left = minutesLeft === null ? null : `${durationText(minutesLeft)} left`;
  if (saver) return left ? `${left}, saving` : 'Battery saver';
  return left ?? 'On battery';
}

export type Charge = 'fine' | 'low' | 'empty';

export const powerCharge = ({ level, pluggedIn }: Power): Charge =>
  pluggedIn || level > 20 ? 'fine' : level > 10 ? 'low' : 'empty';
