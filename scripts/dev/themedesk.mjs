/**
 * Wears every theme in the real app on the real desktop: is the room for maximised windows right after every change, does
 * the window exist exactly where the dock is drawn (closed, with a card open, and closed again), how smooth is the change,
 * and is the choice still there after a restart. The Windows taskbar stays, mouse and keyboard are not touched, but a
 * second dock stands on the screen for half a minute and maximised windows move.
 *   node scripts/dev/themedesk.mjs <superbar.exe> [theme,theme]
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { launch } from './drive.mjs';

const [exe, list = 'tide,skyline,facet,arches,comb,islands'] = process.argv.slice(2);
const DATA = '.dev/data-themes';
const HEIGHT = 1080;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('./hands.ps1', import.meta.url))], { stdio: ['pipe', 'pipe', 'inherit'] });
process.on('exit', () => child.kill());
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
await lines.next();
const hand = async (line) => (child.stdin.write(line + '\n'), (await lines.next()).value);
// Whose window is at each of these points? Many at once, a question each would take a minute.
await hand(`function Own($id,$points){$s='';foreach($q in $points.Split(' ')){$a=$q.Split(',');$p=New-Object U+P;$p.x=[int]$a[0];$p.y=[int]$a[1];$o=0;[void][U]::GetWindowThreadProcessId([U]::GetAncestor([U]::WindowFromPoint($p),2),[ref]$o);$s+=[int]($o -eq $id)};$s}`);

let failed = 0;
const check = async (name, run) => {
  try {
    const note = await run();
    console.log(`ok    ${name}${note ? `  (${note})` : ''}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n      ${String(error.message).split('\n').filter(Boolean).slice(0, 4).join('\n      ')}`);
  }
};

rmSync(DATA, { recursive: true, force: true });
const before = await hand('Fresh-WorkBottom');
let app = await launch({ exe, data: DATA });
let dock = await app.page('dock');
await dock.waitForSelector('.island .row');
await wait(1500);
const invoke = (command, args) => dock.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [command, args]);
const topic = async (name) => (await invoke('snapshot')).find((m) => m.topic === name)?.value;
const session = await dock.context().newCDPSession(dock);

/** On a grid over the whole dock: where something is drawn, and whose window Windows finds there. */
async function matches() {
  await session.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  const { data } = await session.send('Page.captureScreenshot', { format: 'png' });
  await session.send('Emulation.setDefaultBackgroundColorOverride');
  const { points, wanted, top } = await dock.evaluate(async ({ data, screen }) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }));
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    const { data: pixels, width, height } = context.getImageData(0, 0, image.width, image.height);
    const alpha = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : pixels[(y * width + x) * 4 + 3]);
    let top = 0;
    for (; top < height; top++) {
      let found = false;
      for (let x = 0; x < width && !found; x += 2) found = alpha(x, top) > 140;
      if (found) break;
    }
    const points = [], wanted = [];
    for (let y = top - 20; y < height - 2; y += Math.max(6, Math.round((height - top) / 26)))
      for (let x = 4; x < width; x += 15) {
        // A shadow and the pixels next to an edge may belong to either side.
        let near = false;
        for (let dy = -16; dy <= 16 && !near; dy += 4) for (let dx = -16; dx <= 16 && !near; dx += 4) near = alpha(x + dx, y + dy) >= 10;
        const drawn = alpha(x, y) > 200;
        if (!drawn && near) continue;
        points.push(`${x},${screen - height + y}`);
        wanted.push(drawn ? '1' : '0');
      }
    return { points, wanted: wanted.join(''), top: height - top };
  }, { data, screen: HEIGHT });
  const found = await hand(`Own ${app.pid} '${points.join(' ')}'`);
  const wrong = points.filter((_, i) => found[i] !== wanted[i]);
  assert.ok(wanted.includes('1') && wanted.includes('0'), 'nothing to compare');
  // The cut corner of an island in Islands has always belonged to it. That is two or three points of the grid.
  assert.ok(wrong.length < points.length / 500, `${wrong.length} of ${points.length} points are not as drawn: ${wrong.slice(0, 6).join('  ')}`);
  return `${wrong.length ? `${wrong.length} in a corner, ` : ''}${points.length} points, ${wanted.replaceAll('0', '').length} on the dock, ${top} px high`;
}

try {
  for (const theme of list.split(',')) {
    const look = (await topic('settings')).appearance;
    const { frames, late } = await dock.evaluate(async (appearance) => {
      const frames = [];
      let last = 0, on = true;
      const { theme } = appearance;
      requestAnimationFrame(function frame(now) {
        if (last) frames.push(now - last);
        last = now;
        if (on) requestAnimationFrame(frame);
      });
      const begun = performance.now();
      void window.__TAURI_INTERNALS__.invoke('settings_intent', { intent: { type: 'setAppearance', appearance } });
      while (!document.querySelector(`.scope[data-theme='${theme}']`) && performance.now() < begun + 2000) await new Promise((done) => requestAnimationFrame(done));
      const late = performance.now() - begun;
      await new Promise((done) => setTimeout(done, 900));
      on = false;
      return { frames, late };
    }, { ...look, theme });
    await check(`${theme}: worn`, async () => {
      assert.ok(await dock.locator(`.scope[data-theme='${theme}'] .island`).count());
      return `after ${late.toFixed(0)} ms, ${(1000 / (frames.reduce((a, b) => a + b, 0) / frames.length)).toFixed(0)} pictures a second, slowest ${Math.max(...frames).toFixed(0)} ms`;
    });
    await check(`${theme}: room for windows`, async () => {
      // As much as the highest island, without what only sticks out of it.
      const island = await dock.evaluate(() => (innerHeight - Math.min(...[...document.querySelectorAll('.island .row')].map((el) => el.getBoundingClientRect().top))) * devicePixelRatio);
      const room = HEIGHT - Number(await hand('Fresh-WorkBottom'));
      assert.ok(room >= island && room < island + 50, `${room} px for islands of ${island.toFixed(0)}`);
      return `${room} px, islands ${island.toFixed(0)}`;
    });
    await check(`${theme}: closed, the window is where the dock is`, matches);
    const press = (selector, type) =>
      dock.evaluate(([selector, type]) => {
        const el = document.querySelector(selector), { x, y } = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: type === 'click' ? 0 : 2, detail: 1, clientX: x + 5, clientY: y + 5 }));
      }, [selector, type]);
    for (const [name, selector, type] of [['the system card', "[data-island='system'] .hit", 'click'], ['the card of an app', "[data-part='app']", 'contextmenu']]) {
      await press(selector, type);
      await wait(1100);
      await check(`${theme}: with ${name}`, async () => {
        assert.equal(await dock.locator('.island.open').count(), 1, 'nothing opened');
        return matches();
      });
    }
    // Opens the one and closes the other, then closes it too.
    for (const pause of [1000, 900]) await press("[data-island='system'] .hit", 'click'), await wait(pause);
    await check(`${theme}: closed again`, async () => {
      assert.equal(await dock.locator('.island.open').count(), 0, 'still open');
      return matches();
    });
  }
  const last = list.split(',').at(-2) ?? list;
  await invoke('settings_intent', { intent: { type: 'setAppearance', appearance: { ...(await topic('settings')).appearance, theme: last } } });
  await wait(900);
  await check('the choice is still there after a restart', async () => {
    assert.equal(await app.stop(), true, 'it did not end by itself');
    assert.equal(JSON.parse(readFileSync(join(DATA, 'settings.json'), 'utf8')).appearance.theme, last);
    app = await launch({ exe, data: DATA });
    dock = await app.page('dock');
    await dock.waitForSelector(`.scope[data-theme='${last}'] .island .row`);
    return last;
  });
} finally {
  await app.stop();
  await wait(400);
  await check('the room is given back', async () => assert.equal(await hand('Fresh-WorkBottom'), before));
  child.stdin.end();
}
console.log(failed ? `${failed} WRONG` : 'all fine');
process.exit(failed ? 1 : 0);
