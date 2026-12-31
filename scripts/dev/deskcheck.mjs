/**
 * Uses the real app on the real desktop, with a real mouse and keyboard. It moves the pointer and takes about 40 s,
 * so nobody should be working on the PC. The Windows taskbar is hidden meanwhile, as in daily use.
 *   node scripts/dev/deskcheck.mjs [exe] [theme]
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { launch } from './drive.mjs';

const exe = process.argv[2] ?? 'src-tauri/target/debug/superbar.exe';
const theme = process.argv[3] ?? 'islands';
const DATA = '.dev/data-desk';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function hands() {
  const script = fileURLToPath(new URL('./hands.ps1', import.meta.url));
  const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { stdio: ['pipe', 'pipe', 'inherit'] });
  process.on('exit', () => child.kill());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  await lines.next();
  const ask = async (line) => (child.stdin.write(line + '\n'), (await lines.next()).value);
  ask.end = () => child.stdin.end();
  return ask;
}

const results = [];
async function check(name, run) {
  try {
    const note = await run();
    results.push(true);
    console.log(`ok    ${name}${note ? `  (${note})` : ''}`);
  } catch (error) {
    results.push(false);
    console.log(`FAIL  ${name}\n      ${String(error.message).split('\n').filter(Boolean).slice(0, 4).join('\n      ')}`);
  }
}

rmSync(DATA, { recursive: true, force: true });
const hand = await hands();
const front = await hand('[U]::GetForegroundWindow().ToInt64()');
const before = await hand('Fresh-WorkBottom');
let app = await launch({ exe, data: DATA, hideTaskbar: true });
let dock = await app.page('dock');
await wait(1800);

const invoke = (command, args) => dock.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [command, args]);
const settings = (intent) => invoke('settings_intent', { intent });
const topic = async (name) => (await invoke('snapshot')).find((m) => m.topic === name)?.value;
const opened = () => dock.locator('[role=dialog]:not([inert])').count();
const zoom = () => dock.evaluate(() => outerWidth / innerWidth);
/** The middle of the right end of an island, on the screen. */
async function spot(id) {
  const box = await dock.locator(`[data-island="${id}"] > .row`).boundingBox();
  const [z, h] = await dock.evaluate(() => [devicePixelRatio, innerHeight]);
  return [Math.round((box.x + box.width - 12) * z), Math.round(1080 - (h - box.y - box.height / 2) * z)];
}
/** The middle of the strip to the left of the dock: desktop. How wide that is depends on the apps and islands there are. */
async function empty() {
  const left = await dock.evaluate(() => Math.min(...[...document.querySelectorAll('[data-island] > .row')].map((row) => row.getBoundingClientRect().left)) * devicePixelRatio);
  assert.ok(left > 20, `no free strip beside the dock, it starts at ${left}`);
  return `${Math.round(left / 2)} 1066`;
}

if (theme !== 'islands') {
  await settings({ type: 'setAppearance', appearance: { ...(await topic('settings')).appearance, theme } });
  await wait(1500);
}
// How much room each theme keeps free is themedesk.mjs' business. Here it only has to stay the same.
const room = theme === 'islands' ? 77 : 1080 - Number(await hand('Fresh-WorkBottom'));

try {
  await check('maximised windows leave room for the dock', async () => {
    const bottom = Number(await hand('Fresh-WorkBottom'));
    assert.equal(bottom, 1080 - room);
    assert.ok(room >= 77 && room < 130, `room of ${room}`);
    return `${theme}: ${room} px`;
  });
  await check('a click opens an island and takes no focus from the app in front', async () => {
    await hand(`[void][U]::SetForegroundWindow([IntPtr]${front})`);
    const was = await hand('Fg');
    const [x, y] = await spot('system');
    await hand(`Click ${x} ${y}`);
    await wait(500);
    assert.equal(await opened(), 1);
    assert.equal(await hand('Fg'), was);
  });
  await check('Esc closes it, although the dock has no focus', async () => {
    await hand('Key 27');
    await wait(500);
    assert.equal(await opened(), 0);
  });
  await check('a click on the desktop closes it', async () => {
    const [x, y] = await spot('system');
    await hand(`Click ${x} ${y}`);
    // While a card opens, the dock's window is a little wider than the dock, and that strip is not desktop yet.
    await wait(900);
    assert.equal(await opened(), 1);
    await hand(`Click ${await empty()}`);
    await wait(500);
    assert.equal(await opened(), 0);
  });
  await check('the gaps between islands belong to the desktop', async () => {
    const [x] = await spot('system');
    assert.match(await hand(`At ${x} 1040`), /^(?!.*explorer)/i);
    assert.match(await hand(`At ${await empty()}`), /explorer/i);
    assert.doesNotMatch(await hand('At 960 700'), /superbar/i);
  });
  await check('Ctrl + Alt + D gives the dock the keyboard, Esc gives it back', async () => {
    await hand(`[void][U]::SetForegroundWindow([IntPtr]${front})`);
    const was = await hand('Fg');
    await hand('Chord @(17,18,68)');
    await wait(400);
    assert.match(await hand('Fg'), /superbar|webview/i, 'the dock has the focus');
    for (let i = 0; i < 12 && !(await dock.evaluate(() => document.activeElement?.closest('[data-island=system]') !== null)); i++) await hand('Key 9');
    await dock.evaluate(() => document.querySelector('[data-island=system] .hit').focus());
    await hand('Key 13');
    await wait(500);
    assert.equal(await opened(), 1, 'Enter opens');
    await hand('Key 27');
    await wait(500);
    assert.equal(await opened(), 0, 'Esc closes');
    await hand('Key 27');
    await wait(400);
    assert.equal(await hand('Fg'), was, 'the second Esc leaves the dock');
  });
  await check('a fullscreen window covers the dock and puts it to sleep', async () => {
    const [x, y] = await spot('system');
    await hand('Cover');
    await wait(500);
    assert.equal((await topic('dock')).suspended, true);
    assert.equal(await hand(`Pixel ${x} ${y}`), '10,120,200');
    await hand('Uncover');
    await wait(1200);
    assert.equal((await topic('dock')).suspended, false);
    assert.notEqual(await hand(`Pixel ${x} ${y}`), '10,120,200');
  });
  await check('the order is still there after a restart', async () => {
    await settings({ type: 'setIslandOrder', order: ['system', 'music', 'battery', 'load', 'apps'] });
    await wait(700);
    assert.equal(await app.stop(), true, 'it ends by itself');
    assert.equal(await hand('Fresh-WorkBottom'), before, 'the room is given back');
    app = await launch({ exe, data: DATA, hideTaskbar: true });
    dock = await app.page('dock');
    await wait(1500);
    assert.equal((await topic('settings')).appearance.theme, theme);
    assert.deepEqual((await topic('settings')).islands.map((i) => i.id), ['system', 'music', 'battery', 'load', 'apps']);
  });
  await check('hiding automatically frees the edge, and the pointer brings the dock back', async () => {
    const [x, y] = await spot('system');
    const bar = await hand(`Pixel ${x} ${y}`);
    const now = (await topic('settings')).dock;
    await hand('Move-To 900 300');
    await settings({ type: 'setDock', dock: { ...now, autoHide: true } });
    await wait(1900);
    assert.equal(Number(await hand('Fresh-WorkBottom')), 1080, 'windows get the whole height');
    assert.notEqual(await hand(`Pixel ${x} ${y}`), bar, 'gone');
    await hand('Move-To 960 1079');
    await wait(700);
    assert.equal(await hand(`Pixel ${x} ${y}`), bar, 'back');
    await hand('Move-To 900 300');
    await wait(1200);
    assert.notEqual(await hand(`Pixel ${x} ${y}`), bar, 'gone again');
    await settings({ type: 'setDock', dock: { ...now, autoHide: false } });
    await wait(900);
    assert.equal(await hand(`Pixel ${x} ${y}`), bar, 'stays');
    assert.equal(Number(await hand('Fresh-WorkBottom')), 1080 - room);
  });
  await check('the size changes at once, and the room with it', async () => {
    const look = (await topic('settings')).appearance;
    await settings({ type: 'setAppearance', appearance: { ...look, size: 'large' } });
    await wait(900);
    const large = Number(await hand('Fresh-WorkBottom'));
    assert.ok(Math.abs(1080 - large - room * 1.2) <= 2, `room of ${1080 - large}`);
    const [x, y] = await spot('system');
    assert.match(await hand(`At ${x} ${y}`), /superbar/i, 'the island is where it is drawn');
    await hand(`Click ${x} ${y}`);
    await wait(500);
    assert.equal(await opened(), 1);
    await hand('Key 27');
    await settings({ type: 'setAppearance', appearance: look });
    await wait(700);
    return `zoom ${(await zoom()).toFixed(2)}`;
  });
} finally {
  await app.stop();
  await wait(300);
  await check('nothing is left behind', async () => assert.equal(await hand('Fresh-WorkBottom'), before));
  await hand(`[void][U]::SetForegroundWindow([IntPtr]${front})`);
  hand.end();
}
console.log(`${results.filter(Boolean).length} of ${results.length}`);
process.exit(results.every(Boolean) ? 0 : 1);
