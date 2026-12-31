/**
 * From the click to the first painted picture of an opening card, per theme, in the finished build (compiled like the app,
 * with the made-up data of the playground). The themes take turns, so that a busy PC slows all of them alike.
 *   node scripts/dev/firstframe.mjs [islands,facet,…] [rounds]
 * The first number is the very first opening of a card after the start, the others are the median of the rest, in ms.
 */
import { createReadStream, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { build } from 'vite';

const [themes = 'islands,tide,skyline,facet,arches,comb', rounds = 4] = process.argv.slice(2);
const OUT = mkdtempSync(join(tmpdir(), 'superbar-page-'));
await build({ configFile: 'vite.config.ts', logLevel: 'error', define: { 'import.meta.env.DEV': 'true' }, build: { outDir: OUT } });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = createServer(({ url }, answer) => {
  const file = join(OUT, new URL(url, 'http://x').pathname.replace(/\/$/, '/index.html'));
  if (!existsSync(file)) return answer.writeHead(404).end();
  answer.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(answer);
}).listen(0, '127.0.0.1');
await new Promise((done) => server.once('listening', done));
const base = `http://127.0.0.1:${server.address().port}`;

const headless = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
const browser = await chromium.launch({ executablePath: existsSync(headless) ? headless : undefined });
const WHAT = ['music', 'load', 'system', 'app'];

/** Script, styles, layout and paint of the first picture. The task after a frame comes when it has been painted. */
const press = (page, what) =>
  page.evaluate(
    (what) =>
      new Promise((done) => {
        const scope = [...document.querySelectorAll('.stage > .scope')].at(-1);
        const el = what === 'app' ? scope.querySelectorAll("[data-part='app']")[1] : scope.querySelector(`[data-island="${what}"] .hit`);
        const { x, y } = el.getBoundingClientRect();
        requestAnimationFrame(() => {
          const { port1, port2 } = new MessageChannel();
          setTimeout(() => {
            const begun = performance.now();
            port1.onmessage = () => done(performance.now() - begun);
            const app = what === 'app';
            el.dispatchEvent(new MouseEvent(app ? 'contextmenu' : 'click', { bubbles: true, cancelable: true, button: app ? 2 : 0, detail: 1, clientX: x + 5, clientY: y + 5 }));
            requestAnimationFrame(() => port2.postMessage(0));
          }, 3);
        });
      }),
    what,
  );

const runs = new Map();
for (const theme of themes.split(',')) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 700 } });
  await page.goto(`${base}/?theme=${theme}&mode=dark&load`);
  await page.waitForSelector('.stage .island .row');
  runs.set(theme, { page, times: Object.fromEntries(WHAT.map((what) => [what, []])) });
}
await new Promise((done) => setTimeout(done, 1200));
for (let round = 0; round < Number(rounds) + 1; round++)
  for (const what of WHAT)
    for (const { page, times } of runs.values()) {
      times[what].push(await press(page, what));
      await page.waitForTimeout(330);
      await page.evaluate(() => window.mock.signal('escape'));
      await page.waitForTimeout(round ? 60 : 200);
    }
const median = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];
console.log(`${''.padEnd(9)}${WHAT.map((what) => what.padStart(16)).join('')}`);
for (const [theme, { times }] of runs)
  console.log(theme.padEnd(9) + WHAT.map((what) => `${times[what][0].toFixed(0)} / ${median(times[what].slice(1)).toFixed(0)}`.padStart(16)).join(''));
await browser.close();
server.close();
rmSync(OUT, { recursive: true, force: true });
