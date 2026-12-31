// node design/logo/board.mjs <out.html>   Draws every idea large, small, in one colour, by day and in the dock.
import { readFileSync, writeFileSync } from 'node:fs';
import { marks, plate } from './marks.mjs';
const font = readFileSync(new URL('../../ui/src/assets/fonts/outfit-latin.woff2', import.meta.url)).toString('base64');
export const dark = { surface: '#1F3C43', seat: '#06191D', deep: '#0B7F8C', mid: '#279AA5', accent: '#45E4F5', ink: '#F1FBFC' };
const light = { surface: '#DDEEF0', seat: '#A9CFD3', deep: '#5DB9C2', mid: '#2C96A1', accent: '#007D8A', ink: '#0F2A2F' };
const rose = { surface: '#442F3B', seat: '#1D1018', deep: '#9A4470', mid: '#B85F8B', accent: '#FF9CCB', ink: '#FFF3F9' };
const amber = { surface: '#3C3524', seat: '#181307', deep: '#86661A', mid: '#A8852F', accent: '#F4C64E', ink: '#FFFAEC' };
export const svg = (m, size, c) => `<svg width="${size}" height="${size}" viewBox="0 0 256 256" aria-hidden="true">${[...(m.plate ? [plate] : []), ...m.shapes].map(([r, d, t]) => `<path fill="${c[r] ?? r}" d="${d}"${t ? ` transform="${t}"` : ''}/>`).join('')}</svg>`;
const mono = (m, size, c) => { const o = { surface: 1, ink: 1, accent: 1, mid: 0.62, deep: 0.5, seat: 0.3 }; return `<svg width="${size}" height="${size}" viewBox="${m.plate && !m.mono ? '36 36 184 184' : '0 0 256 256'}">${(m.mono ?? m.shapes).map(([r, d, t]) => `<path fill="${c}" fill-opacity="${o[r]}" d="${d}"${t ? ` transform="${t}"` : ''}/>`).join('')}</svg>`; };
const row = (m) => `<section><div class="big">${svg(m, 168, dark)}</div><div class="rest"><h2>${m.name}</h2><p>${m.idea}</p>
<div class="line d"><span>${[64, 48, 32, 24, 16].map((s) => svg(m, s, dark)).join('')}</span><span class="cell">${mono(m, 28, '#45E4F5')}</span></div>
<div class="line l"><span>${[64, 48, 32, 24, 16].map((s) => svg(m, s, dark)).join('')}</span>${mono(m, 28, '#0F2A2F')}</div>
<div class="line w"><span class="word">${svg(m, 44, dark)}SuperBar</span><span>${svg(m, 40, rose)}${svg(m, 40, amber)}${svg(m, 40, light)}</span></div></div></section>`;
writeFileSync(process.argv[2], `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:Outfit;src:url(data:font/woff2;base64,${font});font-weight:100 900}
body{margin:0;font-family:Outfit,sans-serif}main{display:grid;gap:28px}section{display:flex;flex-wrap:wrap;gap:20px;align-items:stretch}.big{flex:0 0 220px;display:grid;place-items:center;background:#0C2B31;border-radius:4px;min-height:220px}.rest{flex:1 1 360px;display:grid;gap:8px;align-content:start}
h2{margin:0;font:600 22px/26px Outfit}p{margin:0 0 4px;font:400 15px/20px Outfit;opacity:.8}.line{display:flex;justify-content:space-between;align-items:center;padding:0 16px;height:72px;border-radius:4px}.line>span{display:flex;align-items:center;gap:14px}.d{background:#101314}.l{background:#EEF1F2}.w{background:#0C2B31;color:#F1FBFC}.word{font:600 30px Outfit;letter-spacing:-.02em}.cell{background:#1F3C43;padding:8px;border-radius:4px}</style><main>${marks.map(row).join('')}</main>`);
