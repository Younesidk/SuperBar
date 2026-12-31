/**
 * What the app does when the PC wakes up, without a sleep: sends its shell window the messages Windows sends, and reads
 * the log. That Windows really sends them only a real sleep can show. Takes about 45 s, touches no mouse.
 *   node scripts/dev/wakecheck.mjs [exe]
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { launch } from './drive.mjs';

const exe = process.argv[2] ?? 'src-tauri/target/debug/superbar.exe';
const DATA = '.dev/data-wake';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const log = () => readdirSync(`${DATA}/logs`).map((f) => readFileSync(`${DATA}/logs/${f}`, 'utf8')).join('').split('\n').filter(Boolean);

const POWER = 0x218;
const SCREEN = 0x8000 + 5;
const SLEEPS = [POWER, 4];
const WOKE = [POWER, 18];
const WOKE_BY_USER = [POWER, 7];
const OFF = [SCREEN, 0];
const ON = [SCREEN, 1];

rmSync(DATA, { recursive: true, force: true });
const app = await launch({ exe, data: DATA, port: 9358 });
const dock = await app.page('dock');
await wait(2500);

/** Sends messages with pauses (numbers, in ms) between them, all from one PowerShell so the times are right. */
function send(...steps) {
  const lines = steps.map((s) => (typeof s === 'number' ? `Start-Sleep -Milliseconds ${s}` : `[void][S]::PostMessage($h, ${s[0]}, [IntPtr]${s[1]}, [IntPtr]::Zero)`));
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type 'using System;using System.Runtime.InteropServices;public class S{[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr FindWindowEx(IntPtr p,IntPtr a,string c,string t);[DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);[DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);}'
    $h = [IntPtr]::Zero; do { $h = [S]::FindWindowEx([IntPtr]::Zero, $h, 'SuperBar.Shell', [NullString]::Value); $p = 0; [void][S]::GetWindowThreadProcessId($h, [ref]$p) } while ($h -ne [IntPtr]::Zero -and $p -ne ${app.pid})
    if ($h -eq [IntPtr]::Zero) { throw 'no shell window' }
    ${lines.join('\n    ')}`]);
}

let failed = 0;
async function check(name, wanted, steps, after = 900) {
  const from = log().length;
  send(...steps);
  await wait(after);
  const lines = log().slice(from);
  const runs = lines.filter((l) => l.includes('running the wake-up steps')).length;
  const drawn = lines.filter((l) => l.includes(' dock: told to draw itself anew')).length;
  const alive = await dock.evaluate(() => document.visibilityState === 'visible' && new Promise((done) => requestAnimationFrame(() => done(true))));
  const ok = runs === wanted && drawn === wanted && alive;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}: steps ${runs}x, dock drawn anew ${drawn}x, wanted ${wanted}x, page ${alive ? 'draws' : 'IS DEAD'}`);
  for (const line of lines.filter((l) => /power:|resumed|anew/.test(l))) console.log(`        ${line.slice(11, 23)} ${line.split(': ').slice(1).join(': ')}`);
}

const start = log();
const registered = !start.some((l) => l.includes('windows will not say'));
const told = start.some((l) => l.includes('power: the screen is on'));
if (!registered || !told) failed++;
console.log(`${registered && told ? 'ok  ' : 'FAIL'}  Windows took both registrations, and has already told the state of the real screen`);

await check('Modern Standby, everything arrives', 1, [OFF, SLEEPS, 1500, WOKE, 60, ON, 80, WOKE_BY_USER]);
await check('the screen first, the message 2 s later', 1, [OFF, SLEEPS, 1000, ON, 2000, WOKE]);
await check('only the message', 1, [SLEEPS, 1000, WOKE]);
await check('only the screen', 1, [OFF, 1000, ON]);
await check('the message twice, as with the old broadcast', 1, [SLEEPS, 500, WOKE, WOKE, WOKE_BY_USER]);
await check('two real wake-ups within seconds', 2, [SLEEPS, 500, WOKE, 1500, SLEEPS, 500, WOKE]);
await check('the screen dims and brightens', 0, [[SCREEN, 2], 300, ON]);
await check('awake in the dark, the screen never comes', 1, [OFF, SLEEPS, 500, WOKE], 11000);
await check('and in the end somebody looks at it', 1, [ON]);
const clean = await app.stop();
if (!clean) failed++;
console.log(`${clean ? 'ok  ' : 'FAIL'}  quits as usual`);
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
