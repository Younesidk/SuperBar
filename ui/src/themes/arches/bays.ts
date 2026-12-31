import type { Dock } from '$design/dock.svelte';
import { play } from '$design/motion';
import { bake } from '$design/spring';
import { CELL, START } from './stone';

/** What stands in one place of the row. */
export interface Bay {
  readonly el: HTMLElement;
  readonly name: string;
  /** It stands for the apps that did not fit. */
  readonly more: boolean;
  /** Its place in the row, or the last one it had. */
  at: number;
  /** All of it has been there. From then on nothing covers it until it has to go. */
  whole: boolean;
  /** Until when it is on its way to that place. */
  until: number;
  /** Where that is from. */
  from: number;
  was: number;
  /** Since when it has no place in the row any more. */
  gone: number | null;
}
/** Everything that stands in a row, and what has just left it. */
export const rows = new WeakMap<Dock, Set<Bay>>();

/** A bay goes in these last pixels. There is still half an arch between the end of the row and the card then. */
const FADE = 10;
const AHEAD = 12;
/** So long the dock takes to push an app to another place, in ms. */
const PUSH = 420;
/** An app whose place another one takes goes while that one slides in front of it. */
const GOING = { frames: [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }], ms: 150 };
const right = (at: number) => START + (at + 1) * CELL;
/** Only the moments at which something changes: a bay stands there for most of the way, or is gone. */
const changes = (steps: readonly number[]): Keyframe[] =>
  steps.map((opacity, i) => ({ opacity, offset: i / (steps.length - 1) }))
    .filter(({ opacity }, i) => i === 0 || i === steps.length - 1 || opacity !== steps[i - 1] || opacity !== steps[i + 1]);
const part = (v: number) => Math.max(0, Math.min(1, v));

/**
 * When a card opens and there is not enough room, the dock takes several apps away at once, and brings them back at
 * once when it closes. Here the end of the row does it, one after the other, as it passes them: `edge` says where it is
 * at `t`. What it has passed is plain wall as far as the end. Returns from where to where that wall goes, step by step.
 */
export function cover(dock: Dock, edge: (t: number) => number, ms: number, now: number): { readonly running: Animation[]; readonly wall: readonly (readonly [from: number, to: number])[] | null } {
  const { apps } = dock;
  const bays = [...(rows.get(dock) ?? [])];
  if (!apps || bays.length === 0) return { running: [], wall: null };
  const here = new Set(apps.apps.map((app) => app.name));
  const count = here.size;
  const stays = (bay: Bay) => (bay.more ? apps.more !== null : here.has(bay.name));
  for (const bay of bays) {
    bay.gone = stays(bay) ? null : (bay.gone ?? now);
    if (!stays(bay)) bay.whole = false;
    else if (bay.at !== bay.was) [bay.until, bay.from] = [now + PUSH, bay.was];
    bay.was = bay.at;
  }
  const more = bays.find((bay) => bay.more && stays(bay));
  /** The rest of the apps slides along with the edge, in front of everything it passes. */
  const ahead = more?.whole && more.until > now ? CELL : 0;
  /** It takes the place of an app, but not before the edge is nearly there. */
  const under = more && !more.whole ? bays.find((bay) => !stays(bay) && !bay.more && bay.at === more.at) : undefined;
  const pushed = more && !more.whole && bays.some((bay) => bay !== more && stays(bay) && bay.whole && bay.until > now && bay.from === more.at);
  const swapped = (w: number) => 1 - part((w - right(count) - 8) / 20);
  const seen = (bay: Bay, w: number): number => {
    if (bay === more) return under || pushed ? swapped(w) : 1;
    if (bay === under) return swapped(w) < 1 ? 1 : 0;
    if (!stays(bay) && bay.more) return 0;
    return part((w - ahead - right(bay.at) + AHEAD) / FADE + 1);
  };
  const loose = bays.filter((bay) => !bay.whole);
  const edges = bake(ms, edge);
  const running = loose.flatMap((bay) => {
    if (bay.gone !== null && !bay.more && bay !== under && bay.at < count) return [play(bay.el, GOING.frames, { duration: GOING.ms, fill: 'both' }, bay.gone)];
    const steps = edges.map((w) => seen(bay, w));
    if (stays(bay) && steps.every((step) => step === 1)) {
      bay.whole = true;
      return [];
    }
    return [play(bay.el, changes(steps), { duration: ms, fill: 'both' }, now)];
  });

  const last = Math.ceil((Math.max(...edges) - START) / CELL);
  /** Whether nothing stands at `at` that hides what is behind it. */
  const free = Array.from({ length: Math.max(0, last) }, (_, at) => {
    const own = bays.filter((bay) => bay.at === at && (stays(bay) || at >= count));
    return (w: number, t: number) => !own.some((bay) => (bay.until <= now + t || t >= ms) && (bay.whole || seen(bay, w) === 1));
  });
  /** From the first place with nothing in it to the last one, and not beyond the end of the row. */
  const holes = edges.map((w, i) => {
    const t = (i / (edges.length - 1)) * ms;
    const empty = free.flatMap((is, at) => (right(at) - CELL < w && is(w, t) ? [at] : []));
    return empty.length > 0 ? ([right(empty[0]!) - CELL, Math.min(w, right(empty.at(-1)!))] as const) : null;
  });
  if (holes.every((hole) => !hole || hole[1] - hole[0] < 0.5)) return { running, wall: null };
  // It is there a step before a bay goes and a step longer than it needs to be: it is behind all of them.
  let end = holes.find((hole) => hole !== null)![0];
  const wall = edges.map((w, i) => {
    const near = (i === edges.length - 1 ? [holes[i]] : holes.slice(Math.max(0, i - 1), i + 2)).filter((hole) => !!hole);
    if (near.length === 0) return [end, end] as const;
    end = Math.min(w, Math.max(...near.map(([, to]) => to)));
    return [Math.min(end, ...near.map(([from]) => from)), end] as const;
  });
  return { running, wall };
}
