/**
 * What every theme costs in the real app, one start per theme: opening and closing every island, then 30 s at rest.
 * Needs a quiet PC. The Windows taskbar stays, and neither the mouse nor the keyboard is used.
 *   node scripts/dev/themeperf.mjs <superbar.exe> <empty folder> [theme,theme] [seconds at rest]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect, launch, pageOf } from './drive.mjs';

const [exe, folder, list = 'islands,tide,skyline,facet,arches,comb', seconds = '30'] = process.argv.slice(2);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const rows = [];

for (const [i, theme] of list.split(',').entries()) {
  const data = join(folder, theme);
  const port = 9381 + i;
  mkdirSync(data, { recursive: true });
  // The first start writes the settings, the second one wears the theme.
  let app = await launch({ exe, data, port });
  await (await app.page('dock')).waitForSelector('.island .row');
  await wait(500);
  await app.stop();
  const file = join(data, 'settings.json');
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  settings.appearance.theme = theme;
  writeFileSync(file, JSON.stringify(settings));
  await wait(700);
  const begun = Date.now();
  app = await launch({ exe, data, port });
  const dock = await app.page('dock');
  await dock.waitForSelector(`.scope[data-theme='${theme}'] .island .row`);
  await wait(1500);
  const line = readFileSync(join(data, 'logs', 'superbar.log'), 'utf8').split('\n').findLast((l) => l.includes('dock on screen'));
  const start = new Date(line.slice(0, 23).replace(' ', 'T')).getTime() - begun;

  const { frames, waits } = await dock.evaluate(async () => {
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const frames = [], waits = [];
    let last = 0, on = true, asked = 0;
    requestAnimationFrame(function frame(now) {
      if (last) frames.push(now - last);
      last = now;
      if (asked) waits.push(performance.now() - asked), (asked = 0);
      if (on) requestAnimationFrame(frame);
    });
    // Twice: the first time everything is built.
    for (let round = 0; round < 2; round++)
      for (const hit of document.querySelectorAll('.island .hit')) {
        if (round === 1) asked = performance.now();
        hit.click();
        await wait(650);
        hit.click();
        await wait(650);
      }
    on = false;
    return { frames, waits };
  });
  // Nobody looks at the page while it rests.
  await app.browser.close();
  await wait(34_000);
  const said = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/dev/measure.ps1', '-RootId', String(app.pid), '-Seconds', seconds], { encoding: 'utf8' }).trim().split('\n').at(-1);
  const page = await pageOf(await connect(port), 'dock');
  await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('dock_intent', { intent: { type: 'quit' } })).catch(() => {});
  for (let k = 0; k < 60 && !app.ended(); k++) await wait(50);
  const sorted = frames.toSorted((a, b) => a - b);
  const part = (p) => sorted[Math.floor((sorted.length - 1) * p)].toFixed(1);
  const [, cpu, , , mb, committed] = said.match(/, ([\d.,]+) % of the PC \(([\d.,]+) % of one core\) over (\d+) s, ([\d.,]+) MB private, ([\d.,]+) MB committed/) ?? [];
  rows.push({ theme, 'start ms': start, 'CPU % at rest': cpu, 'private MB': mb, 'committed MB': committed, 'frame ms, middle': part(0.5), '99 %': part(0.99), slowest: part(1), 'over 34 ms': frames.filter((f) => f > 34).length, frames: frames.length, 'click to frame ms': waits.length ? Math.round(Math.max(...waits)) : null, 'quit by itself': app.ended() });
  console.log(JSON.stringify(rows.at(-1)));
}
console.table(rows);
process.exit(0);
