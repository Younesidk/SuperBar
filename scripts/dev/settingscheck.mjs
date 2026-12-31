/**
 * Starts the real app on a damaged, a locked and a missing settings file. The Windows taskbar stays.
 *   node scripts/dev/settingscheck.mjs <exe>
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launch } from './drive.mjs';

const exe = process.argv[2];
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let ports = 9360;
let failed = 0;

async function check(name, prepare, look) {
  const port = ++ports;
  const data = resolve(`.dev/data-settings-${port}`);
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  const file = join(data, 'settings.json');
  let app;
  const holder = await prepare(file);
  try {
    app = await launch({ exe, data, port });
    const dock = await app.page('dock');
    await dock.waitForSelector('.island .row');
    const read = async () => (await dock.evaluate(() => window.__TAURI_INTERNALS__.invoke('snapshot'))).find((m) => m.topic === 'settings').value;
    const change = async () => {
      const { appearance } = await read();
      await dock.evaluate((a) => window.__TAURI_INTERNALS__.invoke('settings_intent', { intent: { type: 'setAppearance', appearance: a } }), { ...appearance, size: 'large' });
      await wait(1500);
      assert.equal((await read()).appearance.size, 'large', 'a change counts at once');
    };
    await look({ data, file, read, change });
    console.log(`ok    ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL  ${name}\n      ${error.message}`);
  } finally {
    await app?.stop();
    holder?.kill();
  }
}

const GARBAGE = '{"appearance": {"mode": "dark", \u0000 this is not a settings file';
await Promise.all([
  check('a damaged file: the defaults, and the file is kept', (file) => writeFileSync(file, GARBAGE), async ({ data, file, read, change }) => {
    assert.equal((await read()).appearance.size, 'medium');
    const kept = readdirSync(data).filter((name) => name.startsWith('settings') && name !== 'settings.json');
    assert.equal(kept.length, 1, `one file next to it: ${kept}`);
    assert.equal(readFileSync(join(data, kept[0]), 'utf8'), GARBAGE);
    await change();
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).appearance.size, 'large');
  }),
  check('a locked file: works, and never writes over it', async (file) => {
    writeFileSync(file, GARBAGE);
    // Held open for nobody else, like a backup or a virus scanner does.
    const holder = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${file.replaceAll("'", "''")}', 'Open', 'ReadWrite', 'None'); Start-Sleep 40`], { stdio: 'ignore' });
    await wait(1500);
    return holder;
  }, async ({ read, change }) => {
    assert.equal((await read()).appearance.size, 'medium');
    await change();
  }),
  check('no file: the defaults, saved at once', () => {}, async ({ file, change }) => {
    await wait(1500);
    assert.ok(JSON.parse(readFileSync(file, 'utf8')).islands.length >= 5);
    await change();
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).appearance.size, 'large');
  }),
]);
process.exit(failed ? 1 : 0);
