/**
 * Windows + number on the real desktop, with real key presses. Takes about two minutes and uses the keyboard, so
 * nobody should be working on the PC, and no other SuperBar may run. Its little apps live on a virtual desktop of their
 * own, which goes again at the end; nothing else on the PC is touched.
 *   node scripts/dev/numbercheck.mjs [exe] [part of a check's name]
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './drive.mjs';

const exe = process.argv[2] ?? 'src-tauri/target/debug/superbar.exe';
const only = process.argv[3] ?? '';
const DATA = '.dev/data-numbers';
const APPS = resolve('.dev/number-apps');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const here = (name) => fileURLToPath(new URL(name, import.meta.url));

async function hands() {
  const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', here('./hands.ps1')], { stdio: ['pipe', 'pipe', 'inherit'] });
  process.on('exit', () => child.kill());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  await lines.next();
  const ask = async (line) => {
    child.stdin.write(line + '\n');
    const { value } = await lines.next();
    if (value.startsWith('error:')) throw new Error(`${line}: ${value}`);
    return value;
  };
  ask.end = () => child.stdin.end();
  return ask;
}

const results = [];
async function check(name, run) {
  if (!new RegExp(only).test(name)) return;
  try {
    const note = await run();
    results.push(true);
    console.log(`ok    ${name}${note ? `  (${note})` : ''}`);
  } catch (error) {
    results.push(false);
    console.log(`FAIL  ${name}\n      ${String(error.message).split('\n').filter(Boolean).slice(0, 5).join('\n      ')}`);
  }
}

rmSync(DATA, { recursive: true, force: true });
mkdirSync(DATA, { recursive: true });
const name = (n) => `App${String(n).padStart(2, '0')}`;
const file = (n) => join(APPS, `${name(n)}.exe`);
// As 1.1.0 wrote it: without the new switch.
writeFileSync(
  join(DATA, 'settings.json'),
  JSON.stringify({
    schema: 1,
    dock: { arrangement: 'centre', hideTaskbar: true, autoHide: false, startWithWindows: false, keyboardShortcut: true },
    apps: { followWindowsPins: false, pins: Array.from({ length: 10 }, (_, i) => ({ id: `n${i}`, name: name(i + 1), path: file(i + 1), pinnedHere: true })) },
  }),
);

const hand = await hands();
await hand(`. '${here('./numbers.ps1')}'`);
await hand(`Make-Apps '${APPS}' 40`);
const before = await hand('Desktops');
const user = await hand('[U]::GetForegroundWindow().ToInt64()');
const [LWIN, SHIFT, CTRL, ALT] = [0x5b, 0x10, 0x11, 0x12];
const key = (n) => 0x30 + (n % 10);
const KEYS = Array.from({ length: 10 }, (_, i) => key(i)).join(',');
const win = (...keys) => hand(`Win @(${keys.join(',')})`);
const front = async () => (await hand('[N]::Front()')).split('#');
const windows = async (n) => (await hand(`[N]::Count('${name(n)}')`)).split(' ').map(Number);
async function until(what, test, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await test()) return;
    if (Date.now() > end) throw new Error(`${what}; in front is ${(await front())[0] || 'nothing'}`);
    await wait(30);
  }
}
const inFront = (n) => until(`${name(n)} should be in front`, async () => (await front())[0] === name(n));
const count = (n, wanted) => until(`${name(n)} should have ${wanted} windows`, async () => (await windows(n))[0] === wanted);

// Before SuperBar starts, so that SuperBar's hook comes first and this one sees what is left.
await hand('$behind=New-Object Spy;$behind.Start()');
/** The keys that got past SuperBar while `act` ran. The numbers go no further than that. */
async function past(act, stop = KEYS) {
  await hand(`$behind.Stop=@(${stop});[void]$behind.Take()`);
  await act();
  await wait(120);
  const keys = (await hand('$behind.Take()')).split(' ').map(Number);
  await hand('$behind.Stop=@()');
  return keys;
}

await win(CTRL, 0x44);
await until('a new virtual desktop', async () => (await hand('Desktops')) !== before);
await wait(700);
const app = await launch({ exe, data: DATA, hideTaskbar: true });
const dock = await app.page('dock');
await wait(1800);
const invoke = (command, args) => dock.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [command, args]);
const topic = async (wanted) => (await invoke('snapshot')).find((m) => m.topic === wanted)?.value;
const apps = (intent) => invoke('island_intent', { id: 'apps', intent });
async function setDock(patch) {
  await invoke('settings_intent', { intent: { type: 'setDock', dock: { ...(await topic('settings')).dock, ...patch } } });
  await wait(500);
}
/** The names on the dock from left to right, as they are on the screen. */
const row = () =>
  dock.evaluate(() =>
    [...document.querySelectorAll("[data-island=apps] [data-part='app']")]
      .sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)
      .map((e) => /App\d\d/.exec(e.ariaLabel)?.[0] ?? e.ariaLabel),
  );
const log = () => readdirSync(`${DATA}/logs`).map((f) => readFileSync(`${DATA}/logs/${f}`, 'utf8')).join('');

try {
  await check('the switch is on for someone who comes from 1.1.0', async () => {
    assert.equal((await topic('settings')).dock.numberKeys, true);
    assert.deepEqual(await row(), Array.from({ length: 10 }, (_, i) => name(i + 1)));
  });
  await check('an app that is closed starts and gets the focus', async () => {
    assert.ok(!(await past(() => win(key(1)))).includes(key(1)), 'nobody else sees the number');
    await inFront(1);
    await count(1, 1);
  });
  await check('the key 0 is the tenth app', async () => {
    await win(key(10));
    await inFront(10);
  });
  await check('an app that is open comes to the front', async () => {
    await win(key(1));
    await inFront(1);
    assert.deepEqual(await windows(1), [1, 0]);
  });
  await check('the app in front is minimised, and comes back', async () => {
    await win(key(1));
    await until('minimised', async () => (await windows(1))[1] === 1);
    await win(key(1));
    await inFront(1);
    assert.deepEqual(await windows(1), [1, 0]);
  });
  await check('with Shift it opens a new window', async () => {
    await win(SHIFT, key(1));
    await count(1, 2);
    await inFront(1);
    await win(SHIFT, key(1));
    await count(1, 3);
    await wait(300);
  });
  await check('every press while Win stays down goes one window further', async () => {
    const seen = new Set();
    await hand(`[N]::Down(${LWIN})`);
    for (let i = 0; i < 3; i++) {
      await hand(`[N]::Down(${key(1)});Start-Sleep -m 20;[N]::Up(${key(1)})`);
      await wait(350);
      const [title, window] = await front();
      assert.equal(title, name(1));
      seen.add(window);
    }
    await hand(`[N]::Up(${LWIN})`);
    assert.equal(seen.size, 3, 'three different windows');
    assert.equal(await hand('[N]::StartWithin(300)'), 'False');
  });
  await check('a number that stays down acts once and types nothing, also when Win is released first', async () => {
    await hand(`[N]::Down(${LWIN});[N]::Down(${key(2)});Start-Sleep -m 400;for($i=0;$i -lt 20;$i++){[N]::Down(${key(2)});Start-Sleep -m 30}`);
    await hand(`[N]::Up(${LWIN});for($i=0;$i -lt 20;$i++){[N]::Down(${key(2)});Start-Sleep -m 30};[N]::Up(${key(2)})`);
    await inFront(2);
    assert.deepEqual(await windows(2), [1, 0]);
    assert.equal(await hand('[N]::Text()'), '<>');
  });
  await check('a position without an app does nothing', async () => {
    await apps({ type: 'unpin', key: file(9).toLowerCase() });
    await wait(400);
    assert.equal((await row()).length, 9);
    const [, was] = await front();
    assert.ok(!(await past(() => win(key(10)))).includes(key(10)), 'Windows does not get it either');
    await wait(500);
    assert.equal((await front())[1], was);
    assert.equal(await hand('[N]::StartWithin(200)'), 'False');
  });
  await check('another order on the dock is another order on the keys', async () => {
    const keys = (await topic('island:apps'))?.data.items.map((item) => item.key) ?? (await invoke('snapshot')).find((m) => m.topic === 'island' && m.value.id === 'apps').value.data.items.map((item) => item.key);
    await apps({ type: 'reorder', keys: [keys[4], keys[2], ...keys.filter((_, i) => i !== 4 && i !== 2)] });
    await wait(500);
    assert.deepEqual((await row()).slice(0, 3), [name(5), name(3), name(1)]);
    await win(key(1));
    await inFront(5);
    await win(key(2));
    await inFront(3);
    await apps({ type: 'reorder', keys });
    await wait(500);
    assert.equal((await row())[0], name(1));
  });
  await check('Start is open: it closes and the app comes', async () => {
    await hand(`[N]::Down(${LWIN});Start-Sleep -m 30;[N]::Up(${LWIN})`);
    await until('Win alone opens Start', async () => (await hand('[N]::StartOpen()')) === 'True');
    await wait(500);
    await win(key(1));
    await inFront(1);
    await wait(400);
    assert.equal(await hand('[N]::StartOpen()'), 'False');
  });
  await check('Start is open: an app that is closed starts in front', async () => {
    await hand(`[N]::Down(${LWIN});Start-Sleep -m 20;[N]::Up(${LWIN})`);
    await until('Start', async () => (await hand('[N]::StartOpen()')) === 'True');
    await wait(400);
    await win(key(7));
    await count(7, 1);
    await wait(700);
    await inFront(7);
  });
  await check('Start is open, 16 times, with quick and with slow fingers', async () => {
    const wrong = [];
    for (let i = 0; i < 16; i++) {
      const [target, open, held] = [1 + (i % 3), [30, 120, 300, 700][i % 4], [0, 150, 400][(i >> 2) % 3]];
      await hand(`[N]::Down(${LWIN});Start-Sleep -m 20;[N]::Up(${LWIN})`);
      await until('Start', async () => (await hand('[N]::StartOpen()')) === 'True');
      await wait(open);
      await hand(`[N]::Down(${LWIN});Start-Sleep -m 15;[N]::Down(${key(target)});Start-Sleep -m 15;[N]::Up(${key(target)});Start-Sleep -m ${held};[N]::Up(${LWIN})`);
      await wait(700);
      const [title] = await front();
      const still = await hand('[N]::StartOpen()');
      if (title !== name(target) || still === 'True') wrong.push(`${target} after ${open} ms, held ${held} ms: ${title}, Start ${still}`);
      if (still === 'True') await hand('Key 27');
    }
    assert.deepEqual(wrong, []);
  });
  await check('20 times in a row, released in every order, Start never opens', async () => {
    const target = key(2);
    const ways = [`Win @(${target})`, `[N]::Down(${LWIN});[N]::Down(${target});[N]::Up(${LWIN});[N]::Up(${target})`, `[N]::Down(${LWIN});[N]::Down(${target});[N]::Up(${target});[N]::Up(${LWIN})`, `Win @(${key(1)}) 2 40`];
    for (let i = 0; i < 20; i++) assert.equal(await hand(`${ways[i % 4]};[N]::StartWithin(300)`), 'False', `round ${i + 1}`);
    await win(key(3));
    await inFront(3);
    assert.equal(await hand('[N]::Text()'), '<>', 'no numbers were typed');
  });
  await check('Win alone still opens Start', async () => {
    await hand(`[N]::Down(${LWIN});Start-Sleep -m 30;[N]::Up(${LWIN})`);
    await until('Start', async () => (await hand('[N]::StartOpen()')) === 'True');
    await wait(400);
    await hand('Key 27');
    await until('Start closes', async () => (await hand('[N]::StartOpen()')) === 'False');
  });
  await check('typing arrives as it is, numbers and numpad included', async () => {
    await win(key(3));
    await until('the app', async () => (await front())[0] === name(3) || (await win(key(3)), false));
    const typed = [0x48, 0x31, 0x32, 0x30, 0x62, 0x45];
    await hand(`foreach($k in ${typed.join(',')}){Key $k};Chord @(${SHIFT},0x31);Start-Sleep -m 100`);
    assert.match(await hand('[N]::Text()'), /^<h1202e!>$/i);
    await hand('1..7|%{Key 8}');
  });
  await check('Win + E, L, D, R and the numpad go on to Windows', async () => {
    const others = [0x45, 0x4c, 0x44, 0x52, 0x61];
    // D first: if this hook did not hold it back, only the desktop would show. L would lock the PC.
    for (const other of [0x44, 0x52, 0x61, 0x45, 0x4c]) assert.ok((await past(() => win(other), others)).includes(other), `${other}`);
  });
  await check('Win + D really shows the desktop, and the windows again', async () => {
    await win(0x44);
    await until('the desktop', async () => !(await front())[0].startsWith('App'));
    await wait(500);
    await win(0x44);
    await until('an app', async () => (await front())[0].startsWith('App'));
  });
  await check('Ctrl and Alt with Win and a number stay with Windows', async () => {
    for (const other of [CTRL, ALT]) assert.ok((await past(() => win(other, key(1)))).includes(key(1)));
    assert.ok((await past(() => win(CTRL, SHIFT, key(1)))).includes(key(1)));
  });
  await check('a French keyboard: the key with & is 1', async () => {
    await hand(`[U]::mouse_event(1,0,0,0,[IntPtr]::Zero);[void](Start-Process '${file(40)}' fr)`);
    await inFront(40);
    await wait(200);
    await hand('[N]::Scan(2,$false);[N]::Scan(2,$true);Start-Sleep -m 100');
    assert.equal(await hand('[N]::Text()'), '<&>', 'it types &');
    await hand(`[N]::Down(${LWIN});[N]::Scan(2,$false);Start-Sleep -m 20;[N]::Scan(2,$true);[N]::Up(${LWIN})`);
    await inFront(1);
    await hand(`Get-Process App40|%{[void]$_.CloseMainWindow()}`);
  });
  await check('an open card closes', async () => {
    await dock.evaluate(() => document.querySelector('[data-island=system] .hit').click());
    await wait(500);
    assert.equal(await dock.locator('[role=dialog]:not([inert])').count(), 1);
    await win(key(2));
    await inFront(2);
    await until('the card closes', async () => (await dock.locator('[role=dialog]:not([inert])').count()) === 0);
  });
  await check('the dock hides automatically: the keys still work', async () => {
    await hand('Move-To 900 300');
    await setDock({ autoHide: true });
    await wait(1300);
    await win(key(1));
    await inFront(1);
    await win(key(4));
    await inFront(4);
    await setDock({ autoHide: false });
  });
  await check('a fullscreen window in front: the app comes over it', async () => {
    await hand('Cover');
    await until('suspended', async () => (await topic('dock')).suspended);
    await win(key(1));
    await inFront(1);
    await hand('$script:cover.Activate();[void][U]::SetForegroundWindow($script:cover.Handle);1..10|%{[Windows.Forms.Application]::DoEvents();Start-Sleep -m 30}');
    await until('suspended again', async () => (await topic('dock')).suspended);
    await win(key(6));
    await inFront(6);
    await hand('Uncover');
    await wait(500);
  });
  await check('behind "+N": the keys count what is seen', async () => {
    const look = (await topic('settings')).appearance;
    await invoke('settings_intent', { intent: { type: 'setAppearance', appearance: { ...look, size: 'large' } } });
    await invoke('settings_intent', { intent: { type: 'setIslandEnabled', id: 'load', enabled: true } });
    const more = () => dock.locator("[data-part='more']").count();
    for (let n = 11; n < 40 && (await more()) === 0; n += 5) {
      if (n > 20) await wait(300);
      await hand(`${n}..${n + 4}|%{[void](Start-Process (Join-Path '${APPS}' "App$_.exe"))}`);
      await count(n + 4, 1);
      await wait(500);
    }
    await wait(900);
    const seen = await row();
    assert.equal(await more(), 1, `there is a +N: ${seen.join(' ')}`);
    const all = (await invoke('snapshot')).find((m) => m.topic === 'island' && m.value.id === 'apps').value.data.items.map((item) => item.name);
    const at = seen.findIndex((shown, i) => shown !== all[i]);
    assert.ok(at >= 0 && at < 10, `the row differs from the list: ${seen.join(' ')}`);
    await win(key(at + 1));
    await inFront(Number(seen[at].slice(3)));
    return `${at + 1} is ${seen[at]}, in the list it is ${all[at]}`;
  });
  await check('after unlocking and after waking up the hook is new and comes first', async () => {
    for (const [what, messages] of [['unlock', [[0x2b1, 7], [0x2b1, 8]]], ['wake-up', [[0x218, 4], [0x218, 18]]]]) {
      await hand('$above=New-Object Spy;$above.Start()');
      await hand(`$above.Stop=@(${KEYS})`);
      try {
      await win(key(1));
      assert.ok((await hand('$above.Take()')).split(' ').includes(String(key(1))), `${what}: the other hook is first`);
      for (const [message, w] of messages) assert.equal(await hand(`[N]::Shell(${app.pid},${message},${w})`), 'sent');
      await wait(900);
      await hand('[void]$above.Take()');
      const [title] = await front();
      const target = title === name(1) ? 2 : 1;
      await win(key(target));
      await inFront(target);
      assert.ok(!(await hand('$above.Take()')).split(' ').includes(String(key(target))), `${what}: SuperBar is first`);
      } finally {
        await hand('$above.End()');
      }
    }
  });
  await check('switched off, without the apps island or with the Windows taskbar, the keys belong to Windows', async () => {
    const island = (enabled) => invoke('settings_intent', { intent: { type: 'setIslandEnabled', id: 'apps', enabled } }).then(() => wait(700));
    const ours = async () => !(await past(() => win(key(1)))).includes(key(1));
    assert.equal(await ours(), true);
    await setDock({ numberKeys: false });
    assert.equal(await ours(), false, 'the switch');
    await setDock({ numberKeys: true });
    await island(false);
    assert.equal(await ours(), false, 'the island');
    await island(true);
    assert.equal(await ours(), true, 'the island is back');
    await setDock({ hideTaskbar: false });
    assert.equal(await ours(), false, 'the taskbar');
    await setDock({ hideTaskbar: true });
    await wait(500);
    assert.equal(await ours(), true);
  });
  await check('typing is not slower', async () => {
    await hand('$behind.End()');
    const on = await hand('[N]::Time(0xE8,300)');
    await setDock({ numberKeys: false });
    const off = await hand('[N]::Time(0xE8,300)');
    await setDock({ numberKeys: true });
    await hand('$behind=New-Object Spy;$behind.Start()');
    await setDock({ numberKeys: false });
    await setDock({ numberKeys: true });
    const [[middle, most], [was]] = [on, off].map((times) => times.split(' ').map(Number));
    assert.ok(middle - was < 1 && most < 8, `${on} against ${off}`);
    return `ms per key, middle/99 %/worst: ${on} with the hook, ${off} without`;
  });
  await check('the log says nothing about keys', () => {
    const lines = log().split('\n').filter((line) => /number|hook|key/i.test(line));
    assert.ok(lines.every((line) => /Windows \+ number belongs to (the dock|Windows)$/.test(line.trim())), lines.join('\n'));
    assert.doesNotMatch(log(), / (WARN|ERROR) /);
    return `${lines.length} lines, all about who has them`;
  });
} finally {
  await app.stop();
  await check('after quitting the keys belong to Windows again', async () => {
    assert.ok((await past(() => win(key(1)))).includes(key(1)));
  });
  await hand('$behind.End()');
  await hand('Uncover');
  await hand(`End-Apps '${APPS}'`);
  await win(CTRL, 0x73);
  await wait(900);
  // Closing it leads to its neighbour. Back to where the user was.
  await hand(`if([U]::IsWindowVisible([IntPtr]${user})){[U]::mouse_event(1,0,0,0,[IntPtr]::Zero);[void][U]::SetForegroundWindow([IntPtr]${user})}`);
  await wait(700);
  for (let i = 0; i < 5 && (await hand('Desktops')) !== before; i++) {
    await win(CTRL, 0x25);
    await wait(600);
  }
  await check('the desktops are as they were', async () => assert.equal(await hand('Desktops'), before));
  hand.end();
}
console.log(`${results.filter(Boolean).length} of ${results.length}`);
process.exit(results.every(Boolean) ? 0 : 1);
