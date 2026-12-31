/**
 * Pictures of the playground, one per query, and everything that goes wrong in it:
 *
 *   node scripts/dev/sketch.mjs .dev/sketches/tide "sheet=tide" "sheet=tide&mode=light&hue=48" "only=tide&black"
 *
 * `&at=90` in a query stops the opening 90 ms after the click. `&scale=2` for a closer look. Needs the server on 5320.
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

const [out, ...queries] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath });

async function shoot(query) {
  const params = new URLSearchParams(query);
  const width = Number(params.get('width') ?? 1720);
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: Number(params.get('scale') ?? 1) });
  page.setDefaultTimeout(20000);
  const problems = new Set();
  page.on('pageerror', (e) => problems.add(`error: ${e.message.split('\n')[0]}`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.add(`${m.type()}: ${m.text().slice(0, 300)}`));
  if (params.has('at'))
    await page.addInitScript((ms) => {
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, timing) {
        const animation = animate.call(this, frames, timing);
        if (document.documentElement.dataset.opening === undefined) return animation;
        requestAnimationFrame(() => {
          animation.pause();
          animation.currentTime = ms;
        });
        return animation;
      };
    }, Number(params.get('at')));
  const name = query.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'all';
  try {
    await page.goto(`${BASE}/playground.html?${query}`, { waitUntil: 'load' });
    await page.waitForSelector('[data-desk] .island .row', { state: 'attached' });
    await page.waitForTimeout(1700);
    await page.screenshot({ path: join(out, `${name}.png`), fullPage: true });
  } catch (error) {
    problems.add(error.message.split('\n')[0]);
  }
  console.log(`${problems.size ? 'PROBLEMS' : 'ok'}  ${join(out, `${name}.png`)}${[...problems].map((p) => `\n   ${p}`).join('')}`);
  await page.close();
  return problems.size;
}

const queue = [...queries];
let bad = 0;
await Promise.all(Array.from({ length: 4 }, async () => { for (let q = queue.shift(); q !== undefined; q = queue.shift()) bad += (await shoot(q)) ? 1 : 0; }));
await browser.close();
process.exitCode = bad ? 1 : 0;
