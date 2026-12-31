/**
 * Switches through every theme again and again, faster than any of the changes takes, and looks for what stays behind.
 *   node scripts/dev/switching.mjs [times] [look]     PORT=5320
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const browsers = join(process.env.LOCALAPPDATA, 'ms-playwright');
const executablePath = [
  join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
  join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe'),
].find(existsSync);
const [times = '50', look = 'mode=dark'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath, args: ['--js-flags=--expose-gc', '--enable-precise-memory-info'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 800 } });
const wrong = [];
page.on('pageerror', (error) => wrong.push(error.message));
page.on('console', (message) => message.type() === 'error' && wrong.push(message.text()));
await page.goto(`http://127.0.0.1:${process.env.PORT ?? 5320}/?${look}`);
await page.waitForTimeout(900);

const result = await page.evaluate(async (times) => {
  const { themes } = await import('/src/themes/index.ts');
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const wear = (theme) => window.mock.backend.settings({ type: 'setAppearance', appearance: { ...window.mock.settings.appearance, theme } });
  const count = () => {
    gc();
    return {
      elements: document.querySelectorAll('*').length,
      leftovers: document.querySelectorAll('.melt, .ghost, [data-changing], [data-appearing]').length,
      animations: document.getAnimations().length,
      heap: Math.round(performance.memory.usedJSHeapSize / 1024),
      region: JSON.stringify(window.mock.told.setRegion?.rects),
      // The minutes go on meanwhile.
      picture: document.querySelector('.scope').innerHTML.replace(/[\d.]+/g, '0').length,
    };
  };
  const ids = [...themes.keys()];
  const settle = async (id) => (wear(id), await wait(1100), count());
  // A song that plays on moves the boat of one theme and the ridge of another.
  document.querySelector('[data-island=music] [data-morph=play]').click();
  // Everything is loaded and warm before anything is counted.
  for (const id of ids) await settle(id);
  const before = {};
  for (const id of ids) before[id] = await settle(id);
  const frames = [];
  let last = performance.now();
  let on = true;
  requestAnimationFrame(function frame(now) {
    frames.push(now - last);
    last = now;
    if (on) requestAnimationFrame(frame);
  });
  const costs = [];
  // Sometimes in the middle of the last change, sometimes just before its end, sometimes in the same frame.
  for (let i = 0; i < times; i++) {
    const from = performance.now();
    wear(ids[(i * 7 + (i >> 2)) % ids.length]);
    // The change itself is one long task that ends before the next frame.
    await new Promise((done) => setTimeout(done));
    costs.push(performance.now() - from);
    await wait([0, 40, 130, 260, 480][i % 5]);
  }
  on = false;
  const after = {};
  for (const id of ids) after[id] = await settle(id);
  return { before, after, frames, costs };
}, Number(times));
await browser.close();

for (const [id, a] of Object.entries(result.before)) {
  const b = result.after[id];
  const bad = ['elements', 'animations', 'region', 'picture'].filter((key) => a[key] !== b[key]);
  if (b.leftovers) bad.push(`${b.leftovers} leftovers`);
  console.log(`${bad.length ? 'BAD ' : 'ok  '} ${id}: ${b.elements} elements, ${b.animations} animations, heap ${a.heap} → ${b.heap} kB ${bad.join(', ')}`);
  if (bad.length) wrong.push(`${id}: ${bad.join(', ')}`);
}
const slow = result.frames.filter((ms) => ms > 34).length;
const costs = result.costs.toSorted((a, b) => a - b);
console.log(`getting ready for a change: middle ${costs[costs.length >> 1].toFixed(1)} ms, worst ${costs.at(-1).toFixed(1)} ms`);
const sorted = result.frames.toSorted((a, b) => a - b);
console.log(`${times} changes, ${result.frames.length} frames: middle ${sorted[sorted.length >> 1].toFixed(1)} ms, 99 % under ${sorted[Math.floor(sorted.length * 0.99)].toFixed(1)} ms, ${slow} over 34 ms`);
if (wrong.length) console.log(`WRONG\n${[...new Set(wrong)].join('\n')}`);
process.exitCode = wrong.length ? 1 : 0;
