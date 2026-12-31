/**
 * An opening or a closing at full speed: every frame the browser paints, on one sheet, with its time in ms. It shows what
 * slow motion cannot: parts of one movement that do not keep up with each other.
 *   PORT=5320 node scripts/dev/real.mjs <out.png> <theme> <island | app0, app1 …> <open | close | from0, from1 …>
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const executablePath = join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
const [out = 'real.png', theme = 'islands', what = 'music', way = 'open'] = process.argv.slice(2);
const [until, columns, width] = [Number(process.env.UNTIL ?? 300), 4, Number(process.env.WIDTH ?? 1720)];
const browser = await chromium.launch({ executablePath: existsSync(executablePath) ? executablePath : undefined });
const page = await browser.newPage({ viewport: { width, height: 700 } });
await page.goto(`http://127.0.0.1:${process.env.PORT ?? 5320}/?theme=${theme}&wall=dark&mode=dark&hue=205&chroma=0.08&load`);
await page.waitForSelector('.stage .island .row');
await page.waitForTimeout(900);

const act = (what) =>
  page.evaluate((what) => {
    const scope = document.querySelector('.stage > .scope:not(.ghost)');
    const app = /^app(\d+)$/.exec(what);
    const el = app ? scope.querySelectorAll("[data-part='app']")[Number(app[1])] : scope.querySelector(`[data-island="${what}"] .hit`);
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent(app ? 'contextmenu' : 'click', { bubbles: true, cancelable: true, button: app ? 2 : 0, detail: 1, clientX: r.x + 5, clientY: r.y + 5 }));
    return { at: Date.now(), x: r.x };
  }, what);

const from = /^from(\d+)$/.exec(way);
if (way === 'close') await act(what);
if (from) await act(`app${from[1]}`);
await page.waitForTimeout(900);
const devtools = await page.context().newCDPSession(page);
const frames = [];
devtools.on('Page.screencastFrame', ({ metadata, data, sessionId }) => {
  frames.push([metadata.timestamp * 1000, data]);
  devtools.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});
await devtools.send('Page.startScreencast', { format: 'jpeg', quality: 88, everyNthFrame: 1 });
await page.waitForTimeout(150);
const begun = way === 'close' ? await page.evaluate(() => (window.mock.signal('escape'), Date.now())) : (await act(what)).at;
await page.waitForTimeout(until + 150);
await devtools.send('Page.stopScreencast');

const shown = frames.map(([time, data]) => [Math.round(time - begun), data]).filter(([time]) => time > 0 && time < until);
const sheet = await browser.newPage({ viewport: { width: columns * 640, height: 400 } });
await sheet.setContent(
  `<body style="margin:0;background:#f0f;display:grid;grid-template-columns:repeat(${columns},1fr);gap:4px;font:12px sans-serif">${shown
    .map(([time, data]) => `<div style="position:relative"><img style="width:100%;display:block" src="data:image/jpeg;base64,${data}"><b style="position:absolute;top:2px;left:4px;color:red">${time} ms</b></div>`)
    .join('')}`,
);
await sheet.screenshot({ path: out, fullPage: true });
console.log(`${shown.length} frames: ${shown.map(([time]) => time).join(' ')}`);
await browser.close();
