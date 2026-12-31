import type { AppsState } from '$lib/contract/AppsState';
import type { AppWindow } from '$lib/contract/AppWindow';
import type { MusicState } from '$lib/contract/MusicState';
import type { SystemState } from '$lib/contract/SystemState';
import { app } from '$lib/state.svelte';

/**
 * Who stands on a dock that is only a picture: the user's own apps and what their PC is doing, but each app in another
 * state, so that one look shows them all. Everything keeps still while the real thing goes on.
 */

/** Tall and flat take turns, so no two shapes run into each other. */
const POSES = ['windows', 'front', 'closed', 'asks'] as const;
type Pose = (typeof POSES)[number];
/** For somebody without a single app on the dock. They show their first letter. */
const STAND_INS = ['Browser', 'Files', 'Mail', 'Notes'];
/** Far enough into the song that everybody sees what a theme does with it. */
const PLAYED = 0.42;
const DURATION = 240;

const window = (id: number, over: Partial<AppWindow> = {}): AppWindow => ({ id, title: '', active: false, minimised: false, attention: false, ...over });
const WINDOWS: Record<Pose, AppWindow[]> = {
  windows: [window(1), window(2), window(3)],
  front: [window(4, { active: true })],
  closed: [],
  asks: [window(5, { attention: true })],
};

const CALM: SystemState = {
  network: { kind: 'wifi', name: null, bars: 3, internet: true, vpn: null },
  wifi: { on: true, canChange: true },
  bluetooth: { on: true, canChange: true },
  volume: { level: 62, muted: false },
  outputs: [],
  brightness: null,
  power: null,
  doNotDisturb: false,
  region: { locale: navigator.language, hour12: false },
};

class Cast {
  // As text: Rust sends a new object for every window title and every second of a song, and none of that is seen here.
  readonly #apps = $derived(
    JSON.stringify(
      ((app.islands.apps as AppsState | null | undefined)?.items ?? [])
        .filter((item) => item.icon && !item.missing)
        .slice(0, POSES.length)
        .map(({ name, icon }) => ({ name, icon })),
    ),
  );
  readonly #song = $derived.by(() => {
    const music = app.islands.music as MusicState | null | undefined;
    const song = music?.sessions.find((session) => session.id === music.current) ?? music?.sessions[0];
    if (!song) return null;
    const duration = song.timeline?.duration || DURATION;
    // Without the colour of its cover: this is about the colours of the dock.
    return JSON.stringify({ ...song, colour: null, timeline: { duration, position: duration * PLAYED, measuredAt: 0, rate: 0 } });
  });

  readonly apps: AppsState = $derived.by(() => {
    const own = JSON.parse(this.#apps) as { name: string; icon: string }[];
    return {
      items: POSES.map((pose, i) => ({
        key: pose,
        name: own[i]?.name ?? STAND_INS[i]!,
        icon: own[i]?.icon ?? null,
        pinned: true,
        windows: WINDOWS[pose],
        badge: null,
        missing: false,
        hasFile: true,
      })),
      hidden: [],
    };
  });

  readonly music: MusicState | null = $derived.by(() => {
    if (this.#song === null) return null;
    const song = JSON.parse(this.#song) as MusicState['sessions'][number];
    return { sessions: [song], current: song.id };
  });

  readonly system: SystemState = $derived((app.islands.system as SystemState | null | undefined) ?? CALM);

  /** The one that opens: the music while there is any, because it has the most to show. */
  readonly star = $derived(this.music ? 'music' : 'system');

  dataOf(id: string): unknown {
    return { apps: this.apps, music: this.music, system: this.system }[id];
  }
}

export const cast = new Cast();
