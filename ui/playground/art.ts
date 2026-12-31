/** Made-up app icons and a cover, drawn here. Real ones come from Windows and the music player. */

const svg = (viewBox: string, body: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`)}`;

const lg = (id: string, a: string, b: string, dir = 'x1="0" y1="0" x2="0" y2="1"') =>
  `<linearGradient id="${id}" ${dir}><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

export type AppState = 'closed' | 'running' | 'focused' | 'attention';

export interface App {
  readonly name: string;
  readonly icon: string;
  readonly state: AppState;
  readonly windows: number;
  readonly badge?: number;
}

const files = svg('0 0 48 48', `<defs>${lg('a', '#ffd978', '#f5ab2e')}${lg('b', '#d98a1c', '#c4740f')}</defs>
  <path d="M4 13a4 4 0 0 1 4-4h9.6a4 4 0 0 1 2.9 1.25L23.2 13H40a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="url(#b)"/>
  <path d="M9 14.5h30a2 2 0 0 1 2 2V30H7V16.5a2 2 0 0 1 2-2z" fill="#fff6df"/>
  <path d="M4 22.5A3.5 3.5 0 0 1 7.5 19h33a3.5 3.5 0 0 1 3.5 3.5V36a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="url(#a)"/>
  <path d="M18 33.5h12" stroke="#b56a08" stroke-width="2.5" stroke-linecap="round" opacity=".55"/>`);

const browser = svg('0 0 48 48', `<defs>${lg('a', '#ff8a5c', '#e0402f', 'x1="0" y1="0" x2="1" y2="1"')}</defs>
  <circle cx="24" cy="24" r="20" fill="url(#a)"/>
  <g fill="none" stroke="#fff1e4" stroke-width="3"><ellipse cx="24" cy="24" rx="8.5" ry="18.5"/><path d="M6 24h36"/></g>
  <circle cx="24" cy="24" r="5.5" fill="#fff1e4"/><circle cx="24" cy="24" r="2.4" fill="#c62f24"/>`);

const editor = svg('0 0 48 48', `<defs>${lg('a', '#7b8cff', '#4a4fe0')}${lg('b', '#57e0d2', '#12a5a8')}</defs>
  <path d="M19.5 7.2L5.3 21.4a3.7 3.7 0 0 0 0 5.2l14.2 14.2 6-6L14.7 24l10.8-10.8z" fill="url(#a)"/>
  <path d="M28.5 7.2l14.2 14.2a3.7 3.7 0 0 1 0 5.2L28.5 40.8l-6-6L33.3 24 22.5 13.2z" fill="url(#b)"/>
  <path d="M22.5 13.2l3-3 3 3-6 6-3-3z" fill="#2f2fae" opacity=".35"/>`);

const chat = svg('0 0 48 48', `<defs>${lg('a', '#ff7fb0', '#e03a86')}</defs>
  <path d="M29 17h9.5a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6v5l-6.5-5H26a6 6 0 0 1-6-6z" fill="#8c2f73"/>
  <path d="M10 6h20a7 7 0 0 1 7 7v10a7 7 0 0 1-7 7H18.5L10 37.5V30a7 7 0 0 1-7-7V13a7 7 0 0 1 7-7z" fill="url(#a)"/>
  <g fill="#fff"><circle cx="13" cy="18" r="2.5"/><circle cx="20" cy="18" r="2.5"/><circle cx="27" cy="18" r="2.5"/></g>`);

const terminal = svg('0 0 48 48', `<defs>${lg('a', '#3c4654', '#1b212b')}</defs>
  <rect x="3.5" y="7" width="41" height="34" rx="5" fill="url(#a)"/>
  <path d="M3.5 12a5 5 0 0 1 5-5h31a5 5 0 0 1 5 5v3h-41z" fill="#596576"/>
  <path d="M11.5 22l6.5 5.5-6.5 5.5" fill="none" stroke="#7df0a4" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M22.5 33.5H34" stroke="#e8eef6" stroke-width="3.4" stroke-linecap="round"/>`);

const mail = svg('0 0 48 48', `<defs>${lg('a', '#f8fbff', '#cfdcf0')}</defs>
  <path d="M5 19L24 5.5 43 19v19a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill="#2c5fb8"/>
  <path d="M10 12.5h28V32H10z" fill="url(#a)"/><path d="M15 18h18M15 23h11" stroke="#7f9cc9" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M5 19.5l19 13 19-13V38a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill="#4f8df0"/>
  <path d="M6.2 40.8L20.5 30l3.5 2.5 3.5-2.5 14.3 10.8A4 4 0 0 1 39 42H9a4 4 0 0 1-2.8-1.2z" fill="#79adff"/>`);

const design = svg('0 0 48 48', `<path d="M24 3.5L41.8 13.75v20.5L24 44.5 6.2 34.25v-20.5z" fill="#7a3df0"/>
  <path d="M24 3.5l17.8 10.25L24 24z" fill="#ffb02e"/><path d="M24 3.5L6.2 13.75 24 24z" fill="#ff7a3d"/>
  <path d="M6.2 13.75v20.5L24 24z" fill="#e63e6d"/><path d="M41.8 13.75v20.5L24 24z" fill="#ffd36a"/>
  <path d="M6.2 34.25L24 44.5V24z" fill="#a638c9"/>`);

const vinyl = svg('0 0 48 48', `<circle cx="24" cy="24" r="20.5" fill="#1d1b22"/>
  <g fill="none" stroke="#4b4754" stroke-width="1.3"><circle cx="24" cy="24" r="17.3"/><circle cx="24" cy="24" r="14.3"/><circle cx="24" cy="24" r="11.3"/></g>
  <path d="M24 24L10.5 8.6A20.5 20.5 0 0 1 20 3.9z" fill="#fff" opacity=".16"/><path d="M24 24l13.5 15.4A20.5 20.5 0 0 1 28 44.1z" fill="#fff" opacity=".12"/>
  <circle cx="24" cy="24" r="8.3" fill="#f2c230"/><path d="M24 15.7a8.3 8.3 0 0 1 0 16.6z" fill="#e08a16"/><circle cx="24" cy="24" r="2" fill="#1d1b22"/>`);

const arcade = svg('0 0 48 48', `<defs>${lg('a', '#a8e05a', '#3f9b3c')}</defs>
  <path d="M14.5 12h19a10.5 10.5 0 0 1 10.3 8.5l1.8 10.2a6.3 6.3 0 0 1-11.3 4.8L30.5 31h-13l-3.8 4.5A6.3 6.3 0 0 1 2.4 30.7l1.8-10.2A10.5 10.5 0 0 1 14.5 12z" fill="url(#a)"/>
  <path d="M15.5 17v9M11 21.5h9" stroke="#0f3d1c" stroke-width="3.4" stroke-linecap="round"/>
  <circle cx="30" cy="24" r="2.7" fill="#0f3d1c"/><circle cx="35.5" cy="18.5" r="2.7" fill="#fff"/>`);

export const apps: readonly App[] = [
  { name: 'Shelf', icon: files, state: 'running', windows: 1 },
  { name: 'Meridian', icon: browser, state: 'running', windows: 3 },
  { name: 'Bracket', icon: editor, state: 'focused', windows: 1 },
  { name: 'Prompt', icon: terminal, state: 'running', windows: 1 },
  { name: 'Murmur', icon: chat, state: 'attention', windows: 1, badge: 2 },
  { name: 'Post', icon: mail, state: 'closed', windows: 0 },
  { name: 'Groove', icon: vinyl, state: 'running', windows: 1 },
  { name: 'Facet', icon: design, state: 'closed', windows: 0 },
  { name: 'Arcade', icon: arcade, state: 'closed', windows: 0 },
];

/** "Skerries" by Marit Solheim: a low sun, bands of water, two islands. */
const ripples = Array.from({ length: 11 }, (_, i) => {
  const y = 236 + i * 15;
  const w = [150, 128, 168, 112, 188, 96, 208, 132, 230, 150, 250][i]!;
  const shift = [0, 14, -12, 20, -8, -24, 10, 30, -16, 6, -4][i]!;
  return `<rect x="${200 - w / 2 + shift}" y="${y}" width="${w}" height="${5 + i * 0.5}" rx="${2.5 + i * 0.25}" fill="#ffd9a8" opacity="${0.95 - i * 0.05}"/>`;
}).join('');

export const cover = svg('0 0 400 400', `<defs>${lg('sky', '#1f3f5b', '#f0805a')}${lg('sea', '#c4513f', '#152c43')}</defs>
  <rect width="400" height="232" fill="url(#sky)"/>
  <circle cx="200" cy="196" r="104" fill="#ffc98a"/><circle cx="200" cy="196" r="78" fill="#ffe2b4"/>
  <rect y="228" width="400" height="172" fill="url(#sea)"/>${ripples}
  <path d="M0 232c18-34 40-52 66-52 24 0 34 20 58 24 20 4 30 14 40 28z" fill="#14283c"/>
  <path d="M400 232c-10-22-30-36-52-36-26 0-40 18-64 22-12 2-22 6-28 14z" fill="#1b3550"/>
  <path d="M0 232h164c-30 10-90 14-164 12z" fill="#0e1e2f"/><path d="M400 232H256c30 8 84 11 144 9z" fill="#132941"/>`);
