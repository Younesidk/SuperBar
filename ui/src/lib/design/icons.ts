/**
 * SuperBar's glyphs, drawn for this project on a 24 x 24 grid.
 *
 * One stroke, round caps and joins. What is absent is dimmed rather than removed: a weak network
 * keeps its outer arcs, a low volume keeps its waves, so an icon never changes size or place.
 * Only the start mark, the transport controls and dots are solid.
 */

export interface Shape {
  readonly d: string;
  /** Filled instead of stroked. */
  readonly solid?: boolean;
  /** The part that is not lit. */
  readonly dim?: boolean;
  /** Always the colour of text, whatever colour the glyph has. Only the start mark has two colours. */
  readonly ink?: boolean;
}

export type Glyph = readonly Shape[];

const line = (d: string): Shape => ({ d });
const dim = (d: string): Shape => ({ d, dim: true });
const solid = (d: string): Shape => ({ d, solid: true });

const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const dot = (x: number, y: number, r = 1.2) => solid(circle(x, y, r));
const rect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;

const ARCS = ['M8.8 15.09a4.6 4.6 0 0 1 6.4 0', 'M5.75 11.93a9 9 0 0 1 12.5 0', 'M2.69 8.76a13.4 13.4 0 0 1 18.62 0'];
const wifi = (strength: number): Glyph => [
  dot(12, 18.4, 1.3),
  ...ARCS.map((d, i) => (i < strength - 1 ? line(d) : dim(d))),
];

const HORN = 'M3.5 10v4a1.2 1.2 0 0 0 1.2 1.2h2.5l3.7 3.1a.8.8 0 0 0 1.3-.6V6.3a.8.8 0 0 0-1.3-.6L7.2 8.8H4.7A1.2 1.2 0 0 0 3.5 10z';
const WAVES = ['M15.6 9.4a3.8 3.8 0 0 1 0 5.2', 'M18.4 6.8a7.5 7.5 0 0 1 0 10.4'];
const volume = (level: number): Glyph => [line(HORN), ...WAVES.map((d, i) => (i < level - 1 ? line(d) : dim(d)))];

const chevron = (d: string): Glyph => [line(d)];

export const icons = {
  /** SuperBar's mark: two islands with a cut corner lock into an S. The same drawing is in `src-tauri/icons/icon.svg`. */
  start: [
    solid('M5.5 2H16.5L21 6.5H7.5V9.75H14.75L10.25 14.25H5.5L3 11.75V4.5Z'),
    { ...solid('M18.5 22H7.5L3 17.5H16.5V14.25H11.75L16.25 9.75H18.5L21 12.25V19.5Z'), ink: true },
  ],

  'wifi-1': wifi(1),
  'wifi-2': wifi(2),
  'wifi-3': wifi(3),
  'wifi-4': wifi(4),
  'wifi-off': [dot(12, 18.4, 1.3), ...ARCS.map(dim), line('M4.5 4.5l15 15')],
  'no-internet': [
    dot(12, 18.4, 1.3),
    line('M2.69 8.76a13.4 13.4 0 0 1 18.62 0'),
    line('M5.75 11.93a9 9 0 0 1 8.4-2.27'),
    line('M8.8 15.09a4.6 4.6 0 0 1 4.4-1.13'),
    line('M19 12.6v3.6'),
    dot(19, 19.2, 1.1),
  ],
  ethernet: [
    line(rect(9, 3.5, 6, 5, 1.5)),
    line(rect(3, 15.5, 6, 5, 1.5)),
    line(rect(15, 15.5, 6, 5, 1.5)),
    line('M12 8.5V12M6 15.5v-2A1.5 1.5 0 0 1 7.5 12h9a1.5 1.5 0 0 1 1.5 1.5v2'),
  ],

  'volume-1': volume(1),
  'volume-2': volume(2),
  'volume-3': volume(3),
  'volume-muted': [line(HORN), line('M16.2 9.6l4.8 4.8M21 9.6l-4.8 4.8')],

  /** Drawn by Icon.svelte with the `level` given. */
  battery: [line(rect(2.5, 7, 16.5, 10, 2.8)), line('M21.6 10.6v2.8')],
  'battery-charging': [
    line('M7 17H5.3a2.8 2.8 0 0 1-2.8-2.8V9.8A2.8 2.8 0 0 1 5.3 7h3.2M13.6 7h2.6A2.8 2.8 0 0 1 19 9.8v4.4a2.8 2.8 0 0 1-2.8 2.8h-3.4M21.6 10.6v2.8'),
    line('M11.4 6.2L8 12.2h5.2L9.9 17.8'),
  ],

  bluetooth: [line('M7 7.6l10 8.8-5 4.4V3.2l5 4.4-10 8.8')],
  headphones: [
    line('M4 15.5v-3a8 8 0 0 1 16 0v3'),
    line('M4 14.2h1.6a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2A1.6 1.6 0 0 1 4 18.4zM20 14.2h-1.6a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2 1.6 1.6 0 0 0 1.6-1.6z'),
  ],
  earbuds: [
    line('M10 8.1a3.4 3.4 0 1 0-3.4 3.4H7v6.9a1.5 1.5 0 0 0 3 0z'),
    line('M14 8.1a3.4 3.4 0 1 1 3.4 3.4H17v6.9a1.5 1.5 0 0 1-3 0z'),
  ],
  mouse: [line(rect(6.5, 3, 11, 18, 5.5)), line('M12 7v3')],
  keyboard: [
    line(rect(2.5, 5.75, 19, 12.5, 2.8)),
    ...[6.6, 10.2, 13.8, 17.4].map((x) => dot(x, 10, 1.05)),
    line('M8.5 14.2h7'),
  ],
  gamepad: [
    line('M7.6 6.5h8.8a5 5 0 0 1 4.9 4.1l.9 4.7a2.7 2.7 0 0 1-4.8 2.1l-1.8-2.3H8.4l-1.8 2.3a2.7 2.7 0 0 1-4.8-2.1l.9-4.7a5 5 0 0 1 4.9-4.1z'),
    line('M8.4 9.2v3.2M6.8 10.8H10'),
    dot(14.8, 11.9, 1.05),
    dot(17, 9.7, 1.05),
  ],
  speaker: [line(rect(6, 2.75, 12, 18.5, 3)), line(circle(12, 14.4, 3.1)), dot(12, 7.2, 1.2)],
  monitor: [line(rect(2.75, 4, 18.5, 12.5, 2.6)), line('M12 16.5V20M8.5 20h7')],
  pen: [line('M4.5 19.5l1.1-4.6L16.4 4.1a1.9 1.9 0 0 1 2.7 0l.8.8a1.9 1.9 0 0 1 0 2.7L9.1 18.4z'), line('M14.2 6.3l3.5 3.5')],
  phone: [line(rect(6.75, 2.75, 10.5, 18.5, 2.8)), line('M11 17.8h2')],
  device: [line(rect(4, 4, 16, 16, 4)), line('M9.8 10.1a2.2 2.2 0 1 1 3.3 1.9c-.7.4-1.1.8-1.1 1.6'), dot(12, 16.4, 1.05)],

  play: [solid('M7.5 5.3v13.4a1.2 1.2 0 0 0 1.8 1l11-6.7a1.2 1.2 0 0 0 0-2l-11-6.7a1.2 1.2 0 0 0-1.8 1z')],
  pause: [solid(rect(6, 4.5, 4.4, 15, 1.4)), solid(rect(13.6, 4.5, 4.4, 15, 1.4))],
  next: [solid('M4.8 6.3v11.4a1 1 0 0 0 1.6.8l8.3-5.7a1 1 0 0 0 0-1.6L6.4 5.5a1 1 0 0 0-1.6.8z'), solid(rect(16.6, 5.3, 2.6, 13.4, 1.2))],
  previous: [solid('M19.2 6.3v11.4a1 1 0 0 1-1.6.8l-8.3-5.7a1 1 0 0 1 0-1.6l8.3-5.7a1 1 0 0 1 1.6.8z'), solid(rect(4.8, 5.3, 2.6, 13.4, 1.2))],

  bell: [line('M5.5 16.6c1.3-1.4 1.7-3 1.7-5.7a4.8 4.8 0 0 1 9.6 0c0 2.7.4 4.3 1.7 5.7z'), line('M10.1 19.7a2.1 2.1 0 0 0 3.8 0'), line('M12 3.6v2.3')],
  moon: [line('M19.9 14.3A8.2 8.2 0 1 1 9.7 4.1a6.6 6.6 0 0 0 10.2 10.2z')],
  sun: [
    line(circle(12, 12, 3.9)),
    line('M12 2.9v1.7M12 19.4v1.7M2.9 12h1.7M19.4 12h1.7M5.56 5.56l1.2 1.2M17.24 17.24l1.2 1.2M5.56 18.44l1.2-1.2M17.24 6.76l1.2-1.2'),
  ],

  'chevron-up': chevron('M6.5 14.6L12 9.1l5.5 5.5'),
  'chevron-down': chevron('M6.5 9.4l5.5 5.5 5.5-5.5'),
  'chevron-left': chevron('M14.6 6.5L9.1 12l5.5 5.5'),
  'chevron-right': chevron('M9.4 6.5l5.5 5.5-5.5 5.5'),
  hidden: [line('M4 13v3.5a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V13'), dot(7.5, 8.5, 1.35), dot(12, 8.5, 1.35), dot(16.5, 8.5, 1.35)],
  pin: [line('M9 3.5h6l-.7 6.2 3 3.5H6.7l3-3.5z'), line('M12 13.2v7.3')],
  close: [line('M6.7 6.7l10.6 10.6M17.3 6.7L6.7 17.3')],
  settings: [line('M3.5 7.5h9.2M18.3 7.5h2.2M3.5 16.5h2.2M11.3 16.5h9.2'), line(circle(15.5, 7.5, 2.8)), line(circle(8.5, 16.5, 2.8))],
  download: [line('M12 3.8v10.7M7.4 10.3l4.6 4.5 4.6-4.5M5 19.7h14')],
  restart: [line('M19.6 12a7.6 7.6 0 1 1-2.5-5.6l2.4 2.2M19.7 4v4.7H15')],
  check: [line('M5 12.7l4.4 4.4L19 7.4')],
  warning: [line('M10.4 4.7L3 17.4a1.8 1.8 0 0 0 1.6 2.7h14.8a1.8 1.8 0 0 0 1.6-2.7L13.6 4.7a1.85 1.85 0 0 0-3.2 0z'), line('M12 9.3v4.2'), dot(12, 16.6, 1.1)],
  shield: [line('M12 3l7.2 2.7v5.4c0 4.7-2.9 8.1-7.2 9.9-4.3-1.8-7.2-5.2-7.2-9.9V5.7z')],
  folder: [line('M3.3 17.5V6.5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.5.7l1.2 1.4h6.8a2 2 0 0 1 2 2v8.9a2 2 0 0 1-2 2H5.3a2 2 0 0 1-2-2z')],
  plus: [line('M12 5v14M5 12h14')],
  more: [dot(5.5, 12, 1.6), dot(12, 12, 1.6), dot(18.5, 12, 1.6)],
  apps: [line(rect(3.75, 3.75, 6.75, 6.75, 1.6)), line(rect(13.5, 3.75, 6.75, 6.75, 1.6)), line(rect(3.75, 13.5, 6.75, 6.75, 1.6)), line(rect(13.5, 13.5, 6.75, 6.75, 1.6))],
  music: [line('M9.2 17.4V5.9l9.6-2.1v11.4'), line(circle(6.7, 17.4, 2.5)), line(circle(16.3, 15.2, 2.5))],
  window: [line(rect(3.25, 4.5, 17.5, 15, 2.4)), line('M3.25 9h17.5')],
  'window-new': [line('M20.75 12.5v4.6a2.4 2.4 0 0 1-2.4 2.4H5.65a2.4 2.4 0 0 1-2.4-2.4V6.9a2.4 2.4 0 0 1 2.4-2.4h6.1M3.25 9.4h8.5'), line('M18 2.9v6.6M14.7 6.2h6.6')],
  palette: [line('M12 3.5a8.5 8.5 0 0 0 0 17c1.3 0 1.9-.9 1.7-1.9-.2-1.2.4-2.3 1.9-2.3h1.9a3 3 0 0 0 3-3C20.5 7.9 16.7 3.5 12 3.5z'), dot(8, 9.6, 1.2), dot(12.4, 7.6, 1.2), dot(7.6, 14, 1.2)],
  dock: [line(rect(3, 4, 18, 16, 2.4)), line('M7 16h2.5M12 16h5')],
  islands: [line(rect(3, 9, 7.5, 6, 1.4)), line(rect(13.5, 9, 7.5, 6, 1.4))],
  info: [line(circle(12, 12, 8.6)), line('M12 11.2v5'), dot(12, 7.9, 1.15)],
  unpin: [line('M9 3.5h6l-.5 4.6M16.6 12.2l1.1 1M13.3 13.2H6.7l3-3.5.2-2.3'), line('M12 13.2v7.3M4.5 4.5l15 15')],
  pulse: [line('M3 12.5h4l2.6-7 4.3 13 2.5-6h4.6')],
  power: [line('M12 3.5v8M7.2 6.3a7.8 7.8 0 1 0 9.6 0')],
  'eye-off': [line('M4 4l16 16M9.9 5.6A8.9 8.9 0 0 1 12 5.35c5.2 0 8.5 4.6 9.3 6.65a13 13 0 0 1-2.6 3.7M14.1 14.2a3 3 0 0 1-4.25-4.25M6.3 7.7A13.5 13.5 0 0 0 2.7 12c.8 2.05 4.1 6.65 9.3 6.65a9 9 0 0 0 3.9-.9')],
  cpu: [line(rect(6.5, 6.5, 11, 11, 1.8)), line('M9.5 3.2v3.3M14.5 3.2v3.3M9.5 17.5v3.3M14.5 17.5v3.3M3.2 9.5h3.3M3.2 14.5h3.3M17.5 9.5h3.3M17.5 14.5h3.3')],
  memory: [line(rect(2.75, 7, 18.5, 9, 1.6)), line('M7 16v2.7M12 16v2.7M17 16v2.7M7.2 10.3v2.4M12 10.3v2.4M16.8 10.3v2.4')],
  external: [line('M13.5 4.5h6v6M19.2 4.8l-8 8M10.5 5.5H6.2a1.7 1.7 0 0 0-1.7 1.7v10.6a1.7 1.7 0 0 0 1.7 1.7h10.6a1.7 1.7 0 0 0 1.7-1.7v-4.3')],
  grip: [dot(9, 6, 1.35), dot(15, 6, 1.35), dot(9, 12, 1.35), dot(15, 12, 1.35), dot(9, 18, 1.35), dot(15, 18, 1.35)],
} as const satisfies Record<string, Glyph>;

export type IconName = keyof typeof icons;

/** Picks the glyph for a value. `strength` and `level` run from 0 to 1. */
export const wifiIcon = (strength: number): IconName =>
  (['wifi-1', 'wifi-2', 'wifi-3', 'wifi-4'] as const)[Math.min(3, Math.max(0, Math.ceil(strength * 4) - 1))]!;

export const volumeIcon = (level: number, muted = false): IconName =>
  muted || level <= 0 ? 'volume-muted' : level < 0.34 ? 'volume-1' : level < 0.67 ? 'volume-2' : 'volume-3';
