/**
 * The whole life of an installation, on this PC, without the real app: pack 0.0.1 and 0.0.2 with the id
 * SuperBar.DevTest, install the first, update to the second from a local folder, uninstall.
 *
 *   node scripts/dev/update-test.mjs              needs a finished release build (npm run build, cargo build --release)
 *
 * It never runs an installer with the real id, and it checks that the real installation did not change.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { connect, launch, pageOf } from './drive.mjs';

const ID = 'SuperBar.DevTest';
const root = resolve('.dev/update-test');
const feed = join(root, 'feed');
const data = join(root, 'data');
const local = process.env.LOCALAPPDATA;
const installed = join(local, ID);
const exe = join(installed, 'current', 'SuperBar.exe');
const PORT = 9345;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(what, check, timeout = 30000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await wait(150);
  }
}
let failed = 0;
const expect = (what, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};

/** Names, sizes, dates and contents of everything below a folder. */
function fingerprint(folder) {
  if (!existsSync(folder)) return 'missing';
  const hash = createHash('sha256');
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      const info = statSync(path);
      if (info.isDirectory()) walk(path);
      else hash.update(`${path}|${info.size}|${info.mtimeMs}|`).update(info.size < 5e6 ? readFileSync(path) : '');
    }
  };
  walk(folder);
  return hash.digest('hex');
}
/** Read only. */
const registry = (key, name) =>
  spawnSync('reg', ['query', key, ...(name ? ['/v', name] : [])], { encoding: 'utf8' }).stdout.trim();
const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const UNINSTALL = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${ID}`;

const pack = (version, notes) =>
  execFileSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/pack.ps1', '-PackId', ID, '-Version', version, '-OutputDir', feed, '-Notes', notes, '-SkipBuild'],
    { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' },
  );

if (existsSync(installed)) throw new Error(`${installed} exists already; remove it first`);
rmSync(root, { recursive: true, force: true });
mkdirSync(feed, { recursive: true });
const real = { app: fingerprint(join(local, 'SuperBar')), data: fingerprint(join(local, 'SuperBarData')), run: registry(RUN) };

pack('0.0.1', 'First test version.');
cpSync(join(feed, `${ID}-win-Setup.exe`), join(root, 'Setup-0.0.1.exe'));
console.log('packed 0.0.1');

const env = { ...process.env, SUPERBAR_DATA_DIR: data, SUPERBAR_KEEP_TASKBAR: '1' };
let app;
try {
  const setup = spawnSync(join(root, 'Setup-0.0.1.exe'), ['--silent'], { env, timeout: 60000 });
  expect('0.0.1 installs', setup.status === 0 && existsSync(exe), `exit ${setup.status}`);

  app = await launch({ exe, data, port: PORT, env: { SUPERBAR_UPDATE_FEED: feed } });
  const talk = (page) => ({
    invoke: (command, args) => page.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [command, args]),
    update: async () => (await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('snapshot'))).find((m) => m.topic === 'update')?.value,
  });
  let ui = talk(await app.page('dock'));
  const intent = (value) => ui.invoke('update_intent', { intent: value });
  const phase = (name) => until(name, async () => ((s) => s?.phase.name === name && s)(await ui.update()));

  let state = await ui.update();
  expect('it knows its version', state.currentVersion === '0.0.1' && state.phase.name === 'idle', JSON.stringify(state));
  await intent('check');
  state = await phase('upToDate');
  expect('with nothing newer it says so', state.lastChecked > 0);

  pack('0.0.2', '- Second test version');
  console.log('packed 0.0.2');
  await intent('check');
  state = await phase('available');
  expect('0.0.2 is offered with its notes', state.phase.version === '0.0.2' && state.phase.notes?.includes('Second'), JSON.stringify(state.phase));
  await intent('download');
  state = await phase('ready');
  expect('it downloads', state.phase.version === '0.0.2');
  await intent('restartAndInstall').catch(() => {});
  await until('the old version to end', () => app.ended());
  expect('the old version ends by itself', true);
  await app.browser.close().catch(() => {});

  const browser = await connect(PORT, 45000);
  ui = talk(await pageOf(browser, 'dock', 20000));
  state = await until('the new version', () => ui.update().catch(() => null));
  expect('it comes back as 0.0.2', state.currentVersion === '0.0.2', JSON.stringify(state));
  const control = await pageOf(browser, 'control', 10000).then(() => true, () => false);
  expect('and opens the Control Center again', control);
  await ui.invoke('dock_intent', { intent: { type: 'quit' } }).catch(() => {});
  await browser.close().catch(() => {});
  await wait(1500);
} finally {
  if (app && !app.ended()) await app.stop();
  if (existsSync(join(installed, 'Update.exe'))) {
    const removed = spawnSync(join(installed, 'Update.exe'), ['--uninstall', '--silent'], { env, timeout: 60000 });
    await until('the folder to go', () => !existsSync(exe), 20000).catch(() => {});
    expect('it uninstalls', !existsSync(exe) && registry(UNINSTALL) === '', `exit ${removed.status}`);
  }
}
expect('the real app is untouched', fingerprint(join(local, 'SuperBar')) === real.app);
expect('its data is untouched', fingerprint(join(local, 'SuperBarData')) === real.data);
expect('autostart entries are untouched', registry(RUN) === real.run);
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
