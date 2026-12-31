/**
 * Half an hour with the real app as the only taskbar: ten quiet minutes, ten in which it is used all the time, ten
 * quiet ones. Memory and handles have to come back to where they were.
 *   node scripts/dev/soak.mjs <exe> <data folder> [minutes of each part]
 */
import { execFile, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { connect, pageOf, pressEscape } from './drive.mjs';

const [exe, data, part = '10'] = process.argv.slice(2);
const minutes = Number(part);
const MINUTE = Number(process.env.SOAK_MINUTE_MS ?? 60_000);
const port = 9381;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const run = promisify(execFile);
mkdirSync(data, { recursive: true });
const child = spawn(resolve(exe), [], {
  env: { ...process.env, SUPERBAR_DATA_DIR: resolve(data), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
  stdio: 'ignore',
});
let ended = false;
child.on('exit', (code) => ((ended = true), console.log(`ended with ${code}`)));
process.on('exit', () => ended || child.kill());

const sample = async (what) => {
  const { stdout } = await run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/dev/measure.ps1', '-RootId', String(child.pid), '-Seconds', '20']);
  console.log(`${what.padEnd(6)} ${stdout.trim().split('\n').at(-1)}`);
};

/** WM_CLOSE for the Control Center, as its close button sends it. */
const CLOSE = `Add-Type 'using System; using System.Runtime.InteropServices; public static class C { [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l); }'
  [C]::PostMessage([C]::FindWindow([NullString]::Value, 'SuperBar Control Center'), 0x10, 0, 0)`;

let opened = 0;
let settings = 0;
/** Islands, cards and previews one after another, and the Control Center once. Connected only for as long as it takes. */
async function use(until) {
  const browser = await connect(port);
  const dock = await pageOf(browser, 'dock');
  const invoke = (command, args) => dock.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [command, args]);
  await invoke('dock_intent', { intent: { type: 'openControlCenter', section: null } }).catch((e) => console.log(`control center: ${e.message.split('\n')[0]}`));
  const control = await pageOf(browser, 'control');
  for (const tab of await control.getByRole('tab').all()) {
    await tab.click();
    await wait(250);
  }
  await run('powershell', ['-NoProfile', '-Command', CLOSE]);
  settings++;
  while (Date.now() < until && !ended) {
    for (const island of await dock.locator('[data-island]').all()) {
      const box = await island.locator('.hit').first().boundingBox().catch(() => null);
      if (!box) continue;
      await dock.mouse.click(box.x + box.width - 6, box.y + box.height - 12);
      await wait(450);
      opened++;
    }
    for (const app of (await dock.locator('.app.running').all()).slice(0, 4)) {
      const box = await app.boundingBox().catch(() => null);
      if (!box) continue;
      await dock.mouse.click(box.x + 25, box.y + 30, { button: 'right' });
      await wait(450);
      opened++;
    }
    pressEscape();
    await wait(400);
  }
  await browser.close();
}

await wait(20_000);
for (let i = 0; i < minutes * 3 && !ended; i++) {
  const end = Date.now() + MINUTE;
  const busy = i >= minutes && i < minutes * 2;
  if (busy) await use(end - 25_000);
  await sample(busy ? 'used' : 'quiet');
  await wait(Math.max(0, end - Date.now()));
}
console.log(`${opened} cards opened, Control Center opened ${settings} times`);
const dock = await pageOf(await connect(port), 'dock');
await dock.evaluate(() => window.__TAURI_INTERNALS__.invoke('dock_intent', { intent: { type: 'quit' } })).catch(() => {});
for (let i = 0; i < 60 && !ended; i++) await wait(50);
console.log(ended ? 'quit by itself' : 'had to be ended');
process.exit(0);
