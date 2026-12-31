/**
 * How fast the real app is: from start to the dock on screen, from a click to the first frame, and how evenly an
 * island opens. The Windows taskbar stays.
 *   node scripts/dev/speed.mjs <exe> <data folder> [starts]
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, pressEscape } from './drive.mjs';

const [exe, data, starts = '3'] = process.argv.slice(2);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const ms = (v) => `${v.toFixed(0)} ms`;

const boots = [];
let app;
for (let i = 0; i < Number(starts); i++) {
  await app?.stop();
  await wait(700);
  const begun = Date.now();
  app = await launch({ exe, data, port: 9371 + i });
  const dock = await app.page('dock');
  await dock.waitForSelector('.island .row');
  await wait(800);
  // The page says when it has painted, and only then is the window shown.
  const line = readFileSync(join(data, 'logs', 'superbar.log'), 'utf8').split('\n').findLast((l) => l.includes('dock on screen'));
  boots.push(new Date(line.slice(0, 23).replace(' ', 'T')).getTime() - begun);
}
console.log(`start of the process to the dock on screen: ${boots.map(ms).join(', ')}`);

const dock = await app.page('dock');
await dock.evaluate(() => {
  const log = (window.speed = { events: [], frames: [] });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (e.name === 'click') log.events.push({ duration: e.duration, wait: e.processingStart - e.startTime, work: e.processingEnd - e.processingStart });
  }).observe({ type: 'event', durationThreshold: 16, buffered: false });
  let last = 0;
  const frame = (now) => {
    if (last) log.frames.push(now - last);
    last = now;
    if (log.on) requestAnimationFrame(frame);
  };
  // Only while something is measured: a page that draws all the time never rests.
  log.start = () => {
    log.events.length = log.frames.length = last = 0;
    log.on = true;
    requestAnimationFrame(frame);
  };
  });
await wait(500);
for (const id of ['system', 'load', 'music', 'battery']) {
  const hit = dock.locator(`[data-island="${id}"] .hit`);
  if ((await hit.count()) === 0) continue;
  const box = await hit.boundingBox();
  const [x, y] = [box.x + box.width - 5, box.y + box.height - 12];
  for (const round of ['first time', 'again', 'again', 'after a rest']) {
    // After thirty quiet seconds the browser gives its memory back.
    if (round === 'after a rest') await wait(36_000);
    // The hand arrives before it clicks.
    await dock.mouse.move(x, y, { steps: 6 });
    await wait(200);
    await dock.evaluate(() => window.speed.start());
    await wait(50);
    await dock.mouse.click(x, y);
    await wait(600);
    const { events, frames } = await dock.evaluate(() => {
      window.speed.on = false;
      return structuredClone({ events: window.speed.events, frames: window.speed.frames });
    });
    const even = [...frames].sort((a, b) => a - b)[frames.length >> 1];
    const late = frames.filter((f) => f > 17.5);
    // An event that took less than 16 ms to reach the screen is not reported at all.
    console.log(
      `${id.padEnd(8)} ${round.padEnd(12)} click to first frame ${events.length ? `${ms(Math.max(...events.map((e) => e.duration)))} (script ${ms(Math.max(...events.map((e) => e.work)))})` : 'under 16 ms'}, ` +
        `${frames.length} frames, usually ${even.toFixed(1)} ms, slowest ${Math.max(...frames).toFixed(1)} ms, ${late.length} longer than a 60 Hz frame`,
    );
    pressEscape();
    await wait(500);
    if (await dock.locator('[role=dialog]:not([inert])').count()) throw new Error(`${id} did not close`);
  }
}
await app.stop();
