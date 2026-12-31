import type { Message, Place } from '../contract';
import type { Shape, Swimmer } from './sea';

/** Where the top of each swell is. No two are the same, so the line along the dock never looks like a pattern. */
const SUMMIT: Record<string, number> = { music: 0.36, battery: 0.6, load: 0.42, system: 0.66, update: 0.4 };

/** Whether the water runs out here because nobody stands beside this island. */
export const ends = (place: Place) => ({ first: place === 'only' || place === 'first', last: place === 'only' || place === 'last' });

export const shapeOf = (id: string, place: Place): Shape => ({
  ...ends(place),
  summit: SUMMIT[id] ?? 0.5,
});

/** A boat sails along with the song, a buoy lies where the water is dangerous, a flag where something has arrived. */
export const swimmerOf = ({ tone }: Message): Swimmer | null => (({ part: 'boat', warn: 'buoy', full: 'flag', plain: null }) as const)[tone];
