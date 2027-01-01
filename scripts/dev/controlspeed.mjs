/**
 * What the Appearance page of the Control Center costs, measured on built pages (never on the dev server, which serves
 * every module on its own). Build one with the invented Windows inside, into a folder of your own:
 *
 *   NODE_ENV=development npx vite build --mode development --minify --outDir <folder>
 *   node scripts/dev/controlspeed.mjs <folder> [another folder ...]
 *
 * WIDTH=1920 HEIGHTS=1032 is the window at full size, SECTION=islands another page as the one that opens.
 * It takes the median of three runs each, in turns, headless and without a server. RUNS=1 HEIGHTS=660 DETAIL=1 says where the time goes.
 */
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const browsers = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const executablePath = [
  join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
  join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe'),
].find(existsSync);
const RUNS = Number(process.env.RUNS ?? 3);
const HEIGHTS = (process.env.HEIGHTS ?? '660,1260').split(',').map(Number);
const WIDTH = Number(process.env.WIDTH ?? 920);
const SECTION = process.env.SECTION ?? 'appearance';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
/** From memory: Windows scans a freshly built file each time it is opened, and the newer folder would look slower. */
const files = new Map();
const read = (file) => files.get(file) ?? files.set(file, readFileSync(file)).get(file);
const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

/** The longest single piece of work of the page, in ms, between two moments. */
async function traced(cdp, work) {
  const events = [];
  const collect = ({ value }) => events.push(...value);
  cdp.on('Tracing.dataCollected', collect);
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'toplevel', '__metadata'] } });
  const result = await work();
  const done = new Promise((ok) => cdp.once('Tracing.tracingComplete', ok));
  await cdp.send('Tracing.end');
  await done;
  cdp.off('Tracing.dataCollected', collect);
  const main = events.find((e) => e.name === 'thread_name' && e.args.name === 'CrRendererMain');
  const tasks = events.filter((e) => e.ph === 'X' && e.name === 'RunTask' && e.pid === main?.pid && e.tid === main?.tid).map((e) => e.dur / 1000);
  if (process.env.DETAIL) {
    const mine = events.filter((e) => e.ph === 'X' && e.pid === main?.pid && e.tid === main?.tid && e.dur > 0);
    const long = mine.filter((e) => e.name === 'RunTask').sort((a, b) => b.dur - a.dur).slice(0, 6);
    for (const task of long) {
      const parts = mine.filter((e) => e !== task && e.name !== 'RunTask' && e.ts >= task.ts && e.ts + e.dur <= task.ts + task.dur + 1 && e.dur > 1500);
      console.log(`    ${(task.dur / 1000).toFixed(1)} ms at ${((task.ts - long[0].ts) / 1000).toFixed(0)}: ${parts.map((e) => `${e.name} ${(e.dur / 1000).toFixed(1)}`).join(', ').slice(0, 300)}`);
    }
    const styles = mine.filter((e) => e.name === 'UpdateLayoutTree' && e.args.elementCount > 20);
    console.log('    styles:', styles.slice(-24).map((e) => `${e.args.elementCount} in ${(e.dur / 1000).toFixed(0)}`).join(', '));
    const sums = {};
    for (const e of mine) sums[e.name] = (sums[e.name] ?? 0) + e.dur / 1000;
    console.log('    all:', Object.entries(sums).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([n, v]) => `${n} ${v.toFixed(0)}`).join(', '));
  }
  return { result, longest: Math.max(0, ...tasks), total: tasks.reduce((a, b) => a + b, 0) };
}

async function run(browser, folder, height) {
  const page = await browser.newPage({ viewport: { width: WIDTH, height } });
  await page.route('**/*', (route) => {
    const file = join(folder, new URL(route.request().url()).pathname);
    return existsSync(file) ? route.fulfill({ body: read(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' }) : route.fulfill({ status: 404 });
  });
  await page.addInitScript(() => {
    let mock;
    Object.defineProperty(window, 'mock', { get: () => mock, set: (value) => {
      mock = value;
      value.backend.ready = () => (window.usable = performance.now());
    } });
    new MutationObserver(() => {
      if (document.querySelectorAll('.scene .island').length !== window.count) (window.count = document.querySelectorAll('.scene .island').length), (window.last = performance.now());
    }).observe(document, { childList: true, subtree: true });
  });
  const cdp = await page.context().newCDPSession(page);
  const url = 'http://control.test/control.html?mode=light&hue=48&chroma=0.09#' + SECTION;
  await page.goto(url); // The second visit has everything compiled, like every opening after the first.
  await page.waitForTimeout(300);
  // By way of an empty page, or else taking down the old one counts as opening the new one.
  const leave = async () => {
    await page.goto('about:blank');
    await page.waitForTimeout(150);
  };
  await leave();
  await page.goto(url); // Without the trace, which slows down the start.
  await page.waitForFunction(() => window.usable !== undefined);
  const usable = await page.evaluate(() => window.usable);
  await page.waitForTimeout(300);
  await leave();
  const heapAfterGc = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576;
  };
  const start = await traced(cdp, async () => {
    await page.goto(url);
    await page.waitForFunction(() => window.usable !== undefined);
    await page.waitForTimeout(900);
    return page.evaluate(() => ({ drawn: window.last ?? window.usable, docks: document.querySelectorAll('.scene').length }));
  });
  const heap = await heapAfterGc();
  await page.getByRole('tab', { name: 'Dock', exact: true }).click();
  await page.waitForTimeout(500);
  const turn = await traced(cdp, async () => {
    await page.getByRole('tab', { name: 'Appearance' }).click();
    await page.waitForTimeout(900);
  });
  // A colour a frame, as fast as they come.
  await page.getByRole('radio', { name: 'My own' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('slider', { name: 'Hue' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const pull = await traced(cdp, () =>
    page.evaluate(async () => {
      const { backend, settings } = window.mock;
      const frames = [];
      let before = await new Promise(requestAnimationFrame);
      for (let i = 0; i < 60; i++) {
        backend.settings({ type: 'setAppearance', appearance: { ...settings.appearance, colour: { source: 'manual', hue: (i * 6) % 360, chroma: 0.12 } } });
        const now = await new Promise(requestAnimationFrame);
        frames.push(now - before);
        before = now;
      }
      return frames.toSorted((a, b) => a - b);
    }),
  );
  await page.close();
  return {
    'can be used, ms': usable,
    'last dock drawn, ms': start.result.drawn,
    'docks drawn': start.result.docks,
    'longest task while opening, ms': start.longest,
    'heap, MB': heap,
    'longest task on turning to the page, ms': turn.longest,
    'work per colour while pulling, ms': pull.total / 60,
    'slowest 1 in 20 frames while pulling, ms': pull.result[57],
  };
}

const folders = process.argv.slice(2).map((folder) => resolve(folder));
const browser = await chromium.launch({ executablePath });
for (const height of HEIGHTS) {
  const found = folders.map(() => []);
  for (let i = 0; i < RUNS; i++) {
    // In turns, so that none of them always has the same place in a round.
    const round = [...folders.entries()];
    for (const [k, folder] of i % 2 ? round.toReversed() : round) found[k].push(await run(browser, folder, height));
  }
  console.log(`\nwindow of ${WIDTH} x ${height}`);
  for (const name of Object.keys(found[0][0])) console.log(`  ${name.padEnd(44)}${found.map((runs) => median(runs.map((r) => r[name])).toFixed(1).padStart(10)).join('')}`);
}
await browser.close();
