/**
 * Pictures of the real UI with invented data, over the playground's wallpapers.
 * Needs the dev server: `npx vite --port 5320 --strictPort`.
 *
 *   node scripts/dev/dockshots.mjs <out folder> [name ...]     the named pictures, or all of them
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.UI ?? 'http://127.0.0.1:5320';
const browsers = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const executablePath = [
  join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
  join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe'),
].find(existsSync);

const CROP = { x: 0, y: 440, width: 1920, height: 640 };
const LOW = { x: 0, y: 940, width: 1920, height: 140 };
const LOOK = {
  light: 'wall=light&mode=light&hue=48&chroma=0.09',
  dark: 'wall=dark&mode=dark&hue=205&chroma=0.08',
  busy: 'wall=busy&mode=dark&hue=145&chroma=0.12',
  neon: 'wall=neon&mode=dark&hue=335&chroma=0.12',
};

// On the right end: the left one may have a button of its own.
const hit = (id) => async (page) => {
  const { x, y, width } = await page.locator(`[data-island="${id}"] .hit`).boundingBox();
  await page.mouse.click(x + width - 5, y + 40);
};
const point = async (page, selector) => {
  await page.hover(selector);
  await page.waitForTimeout(900);
};
const right = (selector) => (page) => page.click(selector, { button: 'right' });
const SHOTS = {
  ...Object.fromEntries(Object.keys(LOOK).map((l) => [`rest-${l}`, { look: l, clip: LOW }])),
  ...Object.fromEntries(
    ['music', 'battery', 'system', 'update'].flatMap((id) => ['dark', 'light'].map((l) => [`${id}-${l}`, { look: l, act: hit(id) }])),
  ),
  'app-dark': { look: 'dark', act: right('.app.running >> nth=1') },
  'app-light': { look: 'light', act: right('.app.focused') },
  'closed-app': { look: 'neon', act: right('.app.closed') },
  'dock-menu': { look: 'busy', act: right('.start') },
  'music-menu': { look: 'light', act: right('[data-island="music"] .hit') },
  'name-tab': { look: 'dark', clip: LOW, act: async (page) => { await page.hover('.app >> nth=4'); await page.waitForTimeout(700); } },
  'name-front': { look: 'light', clip: LOW, act: async (page) => { await page.hover('.app.focused'); await page.waitForTimeout(700); } },
  'pictures-two': { look: 'dark', act: (page) => point(page, '.app:has(.seat i + i)') },
  'pictures-front': { look: 'light', act: (page) => point(page, '.app.focused') },
  'pictures-edge': { look: 'busy', act: (page) => point(page, '.app.running >> nth=0') },
  'app-two': { look: 'neon', act: right('.app:has(.seat i + i)') },
  trouble: { look: 'busy', query: 'scenario=trouble', clip: LOW },
  'system-outputs': { look: 'dark', act: async (page) => { await hit('system')(page); await page.waitForTimeout(400); await page.click('.output'); } },
  'trouble-system': { look: 'dark', query: 'scenario=trouble', act: hit('system') },
  many: { look: 'neon', query: 'scenario=many', clip: LOW },
  'many-open': { look: 'neon', query: 'scenario=many', act: (page) => page.click('.app.rest') },
  quiet: { look: 'light', query: 'scenario=quiet', clip: LOW },
  'load-dark': { look: 'neon', query: 'load', act: hit('load') },
  'load-light': { look: 'light', query: 'load', act: hit('load') },
  'load-rest': { look: 'dark', query: 'load', clip: LOW },
  spread: { look: 'dark', query: 'arrange=spread', clip: LOW },
};

async function shoot(browser, name, out) {
  const { look, query = '', act, clip = CROP } = SHOTS[name];
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.setDefaultTimeout(15000);
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => ['error', 'warning'].includes(message.type()) && problems.push(message.text()));
  try {
    await page.goto(`${BASE}/index.html?${LOOK[look]}&${query}`, { waitUntil: 'load' });
    await page.waitForSelector('main .island .row');
    await page.evaluate(async (wall) => {
      const { paint } = await import('/playground/walls.ts');
      const back = document.createElement('canvas');
      back.style.cssText = 'position:fixed;inset:0;z-index:-1';
      document.body.prepend(back);
      paint(back, wall, 1920, 1080);
    }, new URLSearchParams(LOOK[look]).get('wall'));
    await page.waitForTimeout(250);
    if (act) {
      await act(page);
      await page.waitForTimeout(650);
    }
    await page.screenshot({ path: join(out, `${name}.png`), clip });
  } catch (error) {
    problems.push(error.message.split('\n').slice(0, 3).join(' '));
    process.exitCode = 1;
  }
  await page.close();
  if (problems.length) console.error(`${name}\n  ${[...new Set(problems)].slice(0, 6).join('\n  ')}`);
}

const [out, ...names] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath });
const queue = names.length ? names : Object.keys(SHOTS);
await Promise.all(
  Array.from({ length: 5 }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) await shoot(browser, name, out);
  }),
);
await browser.close();
