/**
 * An invented Windows for the browser: `npm run dev`, then open index.html or control.html.
 *
 * It answers intents the way Rust does, so every interaction can be tried without the app. Query parameters:
 * `scenario=normal|quiet|trouble|many`, `mode=light|dark|system`, `size=small|medium|large`, `hue=` and `chroma=` for
 * the wallpaper, `width=` for the monitor, `apps=` for how many there are and `islands=music,system` for those that
 * are switched on. `window.mock` gives scripts direct access. Never part of a release build.
 */
import { apps as art, cover } from '../../../playground/art';
import type { AppItem } from '$lib/contract/AppItem';
import type { AppsIntent } from '$lib/contract/AppsIntent';
import type { AppsState } from '$lib/contract/AppsState';
import type { BatteryIntent } from '$lib/contract/BatteryIntent';
import type { BatteryState } from '$lib/contract/BatteryState';
import type { DockIntent } from '$lib/contract/DockIntent';
import type { DockState } from '$lib/contract/DockState';
import type { LoadIntent } from '$lib/contract/LoadIntent';
import type { LoadState } from '$lib/contract/LoadState';
import type { MusicIntent } from '$lib/contract/MusicIntent';
import type { MusicSession } from '$lib/contract/MusicSession';
import type { MusicState } from '$lib/contract/MusicState';
import type { Settings } from '$lib/contract/Settings';
import type { SettingsIntent } from '$lib/contract/SettingsIntent';
import type { Signal } from '$lib/contract/Signal';
import type { StateMessage } from '$lib/contract/StateMessage';
import type { SystemIntent } from '$lib/contract/SystemIntent';
import type { SystemState } from '$lib/contract/SystemState';
import type { ThemeState } from '$lib/contract/ThemeState';
import type { UpdateIntent } from '$lib/contract/UpdateIntent';
import type { UpdateState } from '$lib/contract/UpdateState';
import type { Backend } from './types';

type Scenario = 'normal' | 'quiet' | 'trouble' | 'many';

const query = new URLSearchParams(location.search);
const pick = <T extends string>(name: string, values: readonly T[]): T =>
  values.find((value) => value === query.get(name)) ?? values[0]!;
const scenario = pick<Scenario>('scenario', ['normal', 'quiet', 'trouble', 'many']);
const clone = <T>(value: T): T => structuredClone(value);

let nextWindow = 100;
const openWindow = (title: string) => ({ id: nextWindow++, title, active: false, minimised: false, attention: false });

function app(index: number): AppItem {
  const { name, icon, state, windows } = art[index % art.length]!;
  const copy = index >= art.length ? ` ${Math.floor(index / art.length) + 1}` : '';
  const count = state === 'closed' ? 0 : windows;
  return {
    key: `app-${index}`,
    name: name + copy,
    icon,
    pinned: index % 4 !== 3,
    windows: Array.from({ length: count }, (_, i) => ({
      ...openWindow(count > 1 ? `Window ${i + 1}` : name),
      active: state === 'focused' && !copy,
      attention: state === 'attention' && !copy,
    })),
    badge: null,
    missing: false,
    hasFile: index % 3 !== 2,
  };
}

const settings: Settings = {
  schema: 1,
  appearance: {
    mode: pick('mode', ['system', 'light', 'dark']),
    colour: { source: 'wallpaper' },
    size: pick('size', ['medium', 'small', 'large']),
    theme: query.get('theme') ?? 'islands',
    themeOptions: {},
  },
  dock: { arrangement: pick('arrange', ['centre', 'spread']), hideTaskbar: true, autoHide: query.has('autohide'), startWithWindows: false, keyboardShortcut: true, numberKeys: true },
  islands: ['apps', 'music', 'battery', 'load', 'system'].map((id) => ({
    id,
    enabled: query.get('islands')?.split(',').includes(id) ?? (id !== 'load' || query.has('load')),
    options: {},
  })),
  apps: { pins: [], followWindowsPins: true },
  updates: { checkAutomatically: true },
};
const defaults = clone(settings);

const theme: ThemeState = {
  wallpaper:
    query.get('hue') === 'none' ? null : { hue: Number(query.get('hue') ?? 40), chroma: Number(query.get('chroma') ?? 0.09) },
  coloured: Number(query.get('coloured') ?? 1),
  windowsDark: !query.has('windowslight'),
};

const dock: DockState = {
  width: Number(query.get('width') ?? innerWidth),
  height: 680,
  scale: devicePixelRatio,
  taskbarHeight: Number(query.get('taskbar') ?? 48),
  suspended: false,
  replacesTaskbar: true,
};

const apps: AppsState = {
  items: Array.from({ length: Number(query.get('apps') ?? (scenario === 'many' ? 34 : art.length)) }, (_, i) => app(i)),
  hidden: [{ key: 'hidden-1', name: 'Facet', icon: art[7]!.icon }],
};

const song = (over: Partial<MusicSession>): MusicSession => ({
  id: 'groove',
  app: 'Groove',
  title: 'Low tide',
  artist: 'Marit Solheim',
  album: 'Skerries',
  artwork: cover,
  colour: { hue: 45, chroma: 0.13 },
  playing: true,
  canPlayPause: true,
  canNext: true,
  canPrevious: true,
  canSeek: true,
  timeline: { position: 107, duration: 252, measuredAt: Date.now(), rate: 1 },
  ...over,
});
const music: MusicState =
  scenario === 'quiet'
    ? { sessions: [], current: null }
    : {
        sessions: [
          song({}),
          song({
            id: 'meridian',
            app: 'Meridian',
            title: 'How tides are measured, and why the answer keeps changing',
            artist: 'Coastline Lectures',
            album: null,
            artwork: null,
            colour: null,
            playing: false,
            canPrevious: false,
            canSeek: false,
            timeline: null,
          }),
        ],
        current: 'groove',
      };

const device = (id: string, name: string, kind: BatteryState['devices'][number]['kind'], level: number | null) => ({
  id,
  name,
  kind,
  level,
  low: level !== null && level <= 20,
  notice: false,
});
const battery: BatteryState =
  scenario === 'quiet'
    ? { phase: 'ready', devices: [] }
    : scenario === 'trouble'
      ? { phase: 'ready', devices: [{ ...device('m', 'Drift mouse', 'mouse', 4), notice: true }, device('p', 'Field phone', 'phone', null)] }
      : {
          phase: 'ready',
          devices: [
            device('m', 'Drift mouse', 'mouse', 14),
            device('k', 'Slate keyboard', 'keyboard', 64),
            device('h', 'Aria headphones', 'headphones', 82),
            device('p', 'Field phone', 'phone', null),
          ],
        };

const system: SystemState = {
  network:
    scenario === 'trouble'
      ? { kind: 'offline', name: null, bars: null, internet: false, vpn: null }
      : { kind: 'wifi', name: 'Harbour', bars: 3, internet: true, vpn: null },
  wifi: { on: true, canChange: true },
  bluetooth: { on: true, canChange: true },
  volume: { level: 62, muted: scenario === 'trouble' },
  outputs: [
    { id: 'a', name: 'Aria headphones', kind: 'headphones', current: true },
    { id: 'b', name: 'Desk speakers', kind: 'speakers', current: false },
    { id: 'c', name: 'Studio display', kind: 'display', current: false },
  ],
  brightness: 80,
  power: { level: scenario === 'trouble' ? 9 : 78, charging: false, pluggedIn: false, saver: false, minutesLeft: 200 },
  doNotDisturb: false,
  region: { locale: navigator.language, hour12: false },
};

const HEAVY = [['Compass Browser', 3420], ['Prism Studio', 2310], ['Shelf', 980], ['Quill', 640], ['Turntable', 412]] as const;
const load: LoadState = {
  processor: 23,
  history: Array.from({ length: 40 }, (_, i) => Math.round(26 + 18 * Math.sin(i / 3.1) + 14 * Math.sin(i * 1.7))),
  memory: 63,
  memoryUsed: 10_160,
  memoryTotal: 16_128,
  heaviest: [],
};

const update: UpdateState = {
  currentVersion: '1.0.0',
  phase:
    scenario === 'quiet'
      ? { name: 'upToDate' }
      : { name: 'available', version: '1.1.0', notes: '- Window previews\n- The dock remembers its order on every monitor' },
  lastChecked: Date.now() - 1000 * 60 * 42,
};

export function createMock(): Backend {
  let receive: (message: StateMessage) => void = () => {};
  const signal = (value: Signal) => receive({ topic: 'signal', value });
  const sendSettings = () => receive({ topic: 'settings', value: clone(settings) });
  const sendDock = () => receive({ topic: 'dock', value: clone(dock) });
  const sendTheme = () => receive({ topic: 'theme', value: clone(theme) });
  const sendUpdate = () => receive({ topic: 'update', value: clone(update) });
  const state: Record<string, unknown> = { apps, music, battery, load, system };
  const sendIsland = (id: string) => receive({ topic: 'island', value: { id, data: clone(state[id]) } });

  const front = (window: number | undefined) => {
    for (const w of apps.items.flatMap((item) => item.windows)) {
      w.active = w.id === window;
      if (w.active) w.minimised = w.attention = false;
    }
  };

  const onApps = (intent: AppsIntent) => {
    const item = 'key' in intent ? apps.items.find((i) => i.key === intent.key) : undefined;
    switch (intent.type) {
      case 'click': {
        if (!item) break;
        const active = item.windows.findIndex((w) => w.active);
        if (item.windows.length === 0) item.windows.push(openWindow(item.name));
        if (active >= 0 && item.windows.length === 1) {
          item.windows[0]!.minimised = true;
          front(undefined);
        } else front(item.windows[(active + 1) % item.windows.length]!.id);
        break;
      }
      case 'newWindow':
        item?.windows.push(openWindow(item.name));
        front(item?.windows.at(-1)?.id);
        break;
      case 'focusWindow':
        front(intent.window);
        break;
      case 'closeWindow':
        for (const i of apps.items) i.windows = i.windows.filter((w) => w.id !== intent.window);
        break;
      case 'closeAll':
        if (item) item.windows = [];
        break;
      case 'pin': {
        if (item) item.pinned = true;
        const at = apps.hidden.findIndex((h) => h.key === intent.key);
        if (at < 0) break;
        const [back] = apps.hidden.splice(at, 1);
        apps.items.push({ ...back!, pinned: true, windows: [], badge: null, missing: false, hasFile: true });
        break;
      }
      case 'unpin':
        if (item) item.pinned = false;
        break;
      case 'reorder':
        apps.items.sort((a, b) => intent.keys.indexOf(a.key) - intent.keys.indexOf(b.key));
        break;
      case 'showPreviews':
        Object.assign((window as unknown as { mock: object }).mock, { previews: intent.previews });
        return;
      case 'seen':
        Object.assign((window as unknown as { mock: object }).mock, { seen: intent.keys });
        return;
      default:
        console.info('mock', intent);
    }
    apps.items = apps.items.filter((i) => i.pinned || i.windows.length > 0);
  };

  const onMusic = (intent: MusicIntent) => {
    const session = music.sessions.find((s) => s.id === intent.session);
    if (!session) return;
    const line = session.timeline;
    const position = line ? line.position + (session.playing ? (Date.now() - line.measuredAt) / 1000 : 0) : 0;
    const place = (at: number) => {
      if (session.timeline) session.timeline = { ...session.timeline, position: at, measuredAt: Date.now() };
    };
    if (intent.type === 'select') music.current = session.id;
    else if (intent.type === 'seek') place(intent.position);
    else if (intent.type === 'playPause') {
      place(position);
      session.playing = !session.playing;
    } else if (intent.type === 'next' || intent.type === 'previous') {
      const titles = ['Low tide', 'Lantern room', 'Salt on the window and other small things'];
      const step = intent.type === 'next' ? 1 : titles.length - 1;
      session.title = titles[(titles.indexOf(session.title) + step) % titles.length]!;
      place(0);
    }
  };

  const onSystem = (intent: SystemIntent) => {
    if (intent.type === 'setVolume') system.volume = { level: intent.level, muted: false };
    else if (intent.type === 'setMuted' && system.volume) system.volume.muted = intent.muted;
    else if (intent.type === 'setOutput') for (const o of system.outputs) o.current = o.id === intent.id;
    else if (intent.type === 'setBrightness') system.brightness = intent.level;
    else if (intent.type === 'setWifi') {
      system.wifi = { on: intent.on, canChange: true };
      system.network = intent.on
        ? { kind: 'wifi', name: 'Harbour', bars: 3, internet: true, vpn: null }
        : { kind: 'offline', name: null, bars: null, internet: false, vpn: null };
    } else if (intent.type === 'setBluetooth') {
      system.bluetooth = { on: intent.on, canChange: true };
      battery.phase = intent.on ? 'ready' : 'bluetoothOff';
      sendIsland('battery');
    }
  };

  const onLoad = (intent: LoadIntent) => {
    load.heaviest = intent.on ? HEAVY.map(([name, memory]) => ({ name, memory, processor: 1 })) : [];
  };
  const onBattery = (intent: BatteryIntent) => {
    if (intent.type === 'noticeSeen') for (const d of battery.devices) if (d.id === intent.device) d.notice = false;
  };

  const onSettings = (intent: SettingsIntent) => {
    const island = 'id' in intent ? settings.islands.find((i) => i.id === intent.id) : undefined;
    if (intent.type === 'setAppearance') settings.appearance = intent.appearance;
    else if (intent.type === 'setDock') settings.dock = intent.dock;
    else if (intent.type === 'setUpdates') settings.updates = intent.updates;
    else if (intent.type === 'setIslandOrder')
      settings.islands.sort((a, b) => intent.order.indexOf(a.id) - intent.order.indexOf(b.id));
    else if (intent.type === 'setIslandEnabled' && island) {
      island.enabled = intent.enabled;
      receive({ topic: 'island', value: { id: island.id, data: island.enabled ? clone(state[island.id]) : null } });
    } else if (intent.type === 'setIslandOption' && island) island.options = { ...island.options, [intent.key]: intent.value };
    else if (intent.type === 'setFollowWindowsPins') settings.apps.followWindowsPins = intent.follow;
    else if (intent.type === 'reset') Object.assign(settings, clone(defaults));
    else if (intent.type === 'importLegacy') throw 'There are no settings from SuperBar 0.1 on this PC.';
    sendSettings();
  };

  const onUpdate = (intent: UpdateIntent) => {
    const { phase } = update;
    if (intent === 'check') {
      update.phase = { name: 'checking' };
      setTimeout(() => {
        update.phase = { name: 'available', version: '1.1.0', notes: '- Window previews' };
        update.lastChecked = Date.now();
        sendUpdate();
      }, 900);
    } else if (intent === 'download' && phase.name === 'available') {
      let percent = 0;
      const timer = setInterval(() => {
        percent += 8;
        update.phase =
          percent < 100 ? { ...phase, name: 'downloading', percent } : { name: 'ready', version: phase.version, notes: phase.notes };
        if (percent >= 100) clearInterval(timer);
        sendUpdate();
      }, 120);
    }
    sendUpdate();
  };

  // What Windows reports to Rust while an island is open.
  let open = false;
  addEventListener('keydown', (event) => event.key === 'Escape' && open && signal('escape'));
  addEventListener('pointerdown', (event) => {
    if (open && !(event.target as Element).closest?.('[data-island]')) signal('clickOutside');
  });
  addEventListener('resize', () => {
    if (query.has('width')) return;
    dock.width = innerWidth;
    sendDock();
  });

  /** The latest dock intent of every kind, for scripts. */
  const told: Partial<Record<DockIntent['type'], DockIntent>> = {};

  const backend: Backend = {
    connect(to) {
      receive = to;
      sendSettings();
      sendTheme();
      sendDock();
      sendUpdate();
      Object.keys(state).forEach(sendIsland);
      return Promise.resolve();
    },
    dock(intent) {
      told[intent.type] = intent;
      if (intent.type === 'setOpen') open = intent.open;
      else if (intent.type !== 'setRegion' && intent.type !== 'reserve') console.info('mock', intent);
    },
    async island(id, intent) {
      const act = { apps: onApps, music: onMusic, battery: onBattery, load: onLoad, system: onSystem }[id] as ((i: unknown) => void) | undefined;
      act?.(intent);
      // Windows never answers in the same moment.
      await new Promise((done) => setTimeout(done, 30));
      sendIsland(id);
    },
    async settings(intent) {
      onSettings(intent);
    },
    update: onUpdate,
    ready() {},
    image: (key) => key,
  };
  Object.assign(window, {
    mock: { backend, told, settings, theme, dock, apps, music, battery, load, system, update, signal, sendDock, sendTheme, sendIsland, sendUpdate },
  });
  return backend;
}
