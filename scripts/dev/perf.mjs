/**
 * What the dock costs while nobody touches it: the whole process tree over a minute. Needs a quiet PC.
 *   node scripts/dev/perf.mjs <superbar.exe> <data folder> [seconds] [islands that are on, comma separated]
 * The page is not connected to a debugger while it is measured.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { connect, pageOf } from './drive.mjs';

const [exe, data, seconds = '60', islands] = process.argv.slice(2);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
mkdirSync(data, { recursive: true });
const file = join(data, 'settings.json');
if (islands && existsSync(file)) {
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  for (const island of settings.islands) island.enabled = islands.split(',').includes(island.id);
  writeFileSync(file, JSON.stringify(settings));
}
const port = 9361;
const child = spawn(resolve(exe), [], {
  env: { ...process.env, SUPERBAR_DATA_DIR: resolve(data), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
  stdio: 'ignore',
});
process.on('exit', () => child.kill());
let ended = false;
child.on('exit', () => (ended = true));
await wait(40_000); // After half a minute the browser has given back what it does not need at rest.
console.log(execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/dev/measure.ps1', '-RootId', String(child.pid), '-Seconds', seconds], { encoding: 'utf8' }).trim());
const page = await pageOf(await connect(port), 'dock');
await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('dock_intent', { intent: { type: 'quit' } })).catch(() => {});
for (let i = 0; i < 60 && !ended; i++) await wait(50);
console.log(ended ? 'quit by itself' : 'had to be ended');
process.exit(0);
