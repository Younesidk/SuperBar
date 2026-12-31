/**
 * Pictures of an island in the middle of opening or closing: the page runs 25 times slower meanwhile.
 * Needs the dev server on port 5320, or on PORT=.
 *   node scripts/dev/film.mjs <out folder> <island> <open|close> [look]     moments in ms: AT=20,45,70
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs'; import { join } from 'node:path';
const SLOW = 25;
const browsers = join(process.env.LOCALAPPDATA, 'ms-playwright');
const executablePath = [join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'), join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe')].find(existsSync);
const [out = '.', id = 'system', dir = 'open', look = 'wall=dark&mode=dark&hue=205&chroma=0.08'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath });
const page = await b.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.log(e.message));
await page.addInitScript((SLOW) => {
  const now = performance.now.bind(performance), later = window.setTimeout.bind(window), raf = window.requestAnimationFrame.bind(window), animate = Element.prototype.animate;
  let from = Infinity;
  const conv = (t) => (t < from ? t : from + (t - from) / SLOW);
  performance.now = () => conv(now());
  window.setTimeout = (f, ms = 0, ...a) => later(f, from === Infinity ? ms : ms * SLOW, ...a);
  window.requestAnimationFrame = (f) => raf((t) => f(conv(t)));
  Element.prototype.animate = function (...a) { const x = animate.apply(this, a); if (from !== Infinity) x.playbackRate = 1 / SLOW; return x; };
  window.__slow = () => { from = now(); };
  window.__now = () => (now() - from) / SLOW;
}, SLOW);
await page.goto(`http://127.0.0.1:${process.env.PORT ?? 5320}/?${look}`);
await page.waitForTimeout(700);
const box = await page.locator(`[data-island="${id}"] .hit`).boundingBox();
const X = box.x + (id === 'apps' ? 200 : Math.min(100, box.width - 25)), Y = box.y + 40;
await page.mouse.move(X, Y); await page.waitForTimeout(400);
if (dir === 'close') { await page.mouse.click(X, Y); await page.waitForTimeout(700); }
await page.evaluate(() => window.__slow());
if (dir === 'close') await page.keyboard.press('Escape'); else await page.mouse.click(X, Y);
const names = [], times = [];
for (const t of (process.env.AT ?? '5,35,65,100,140,180,240,300,380').split(',').map(Number)) {
  const wait = await page.evaluate((t) => (t - window.__now()) * 25, t); if (wait > 0) await page.waitForTimeout(wait);
  times.push(Math.round(await page.evaluate(() => window.__now())));
  const name = `film-${id}-${dir}-${t}`; await page.screenshot({ path: join(out, `${name}.png`), clip: { x: Math.max(0, box.x - 160), y: 660, width: 640, height: 420 } }); names.push(name);
}
console.log(times.join(' ')); console.log(names.join(' '));
await b.close();
