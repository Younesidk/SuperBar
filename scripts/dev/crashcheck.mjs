/**
 * Kills the page, then the browser, of a running SuperBar, and checks that there is always a dock or a taskbar.
 * Hides the Windows taskbar meanwhile, like deskcheck. 
 *   node scripts/dev/crashcheck.mjs <superbar.exe>
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { connect, launch, pageOf } from './drive.mjs';

const exe = process.argv[2];
const DATA = '.dev/data-crash';
const PORT = 9334;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const script = fileURLToPath(new URL('./hands.ps1', import.meta.url));
const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { stdio: ['pipe', 'pipe', 'inherit'] });
process.on('exit', () => child.kill());
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
await lines.next();
const hand = async (line) => (child.stdin.write(line + '\n'), (await lines.next()).value);
await hand(`Add-Type -Name H -Namespace W -MemberDefinition '[DllImport("user32.dll")]public static extern bool RegisterHotKey(IntPtr h,int i,uint m,uint v);[DllImport("user32.dll")]public static extern bool UnregisterHotKey(IntPtr h,int i);'`);

const taskbar = async () => (await hand(`[U]::IsWindowVisible([U]::FindWindowEx([IntPtr]::Zero,[IntPtr]::Zero,'Shell_TrayWnd',[NullString]::Value))`)) === 'True';
/** Milliseconds until the taskbar is visible (or not). */
async function until(visible, limit, what) {
  const start = Date.now();
  while (Date.now() - start < limit) {
    if ((await taskbar()) === visible) return Date.now() - start;
    await wait(20);
  }
  throw new Error(`${what}: the taskbar is not ${visible ? 'visible' : 'hidden'} after ${limit} ms`);
}
const invoke = (page, command, args) => page.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [command, args]);
const escapeIsFree = async () => (await hand('$f=[W.H]::RegisterHotKey([IntPtr]::Zero,77,0x4000,27);if($f){[void][W.H]::UnregisterHotKey([IntPtr]::Zero,77)};$f')) === 'True';

rmSync(DATA, { recursive: true, force: true });
assert.equal(await taskbar(), true, 'start with a visible taskbar');
const app = await launch({ exe, data: DATA, port: PORT, hideTaskbar: true });
let failed = false;
try {
  console.log(`hidden ${await until(false, 10000, 'start')} ms after the browser answered`);
  await wait(1500);

  const dock = await app.page('dock');
  await invoke(dock, 'dock_intent', { intent: { type: 'setOpen', open: true } });
  await wait(300);
  assert.equal(await escapeIsFree(), false, 'Esc belongs to the open island');
  const session = await dock.context().newCDPSession(dock);
  session.send('Page.crash').catch(() => {});
  console.log(`page crash: taskbar back after ${await until(true, 3000, 'page crash')} ms`);
  assert.equal(await escapeIsFree(), true, 'Esc works in other apps again');
  console.log(`            dock in charge again ${await until(false, 10000, 'reload')} ms later`);
  await wait(1500);
  assert.equal(await taskbar(), false, 'and it stays that way');

  const browserPid = await hand(`(Get-CimInstance Win32_Process -Filter "ParentProcessId=${app.pid} AND Name='msedgewebview2.exe'" | Select-Object -First 1).ProcessId`);
  assert.match(browserPid, /^\d+$/);
  await hand(`Stop-Process -Id ${browserPid} -Force`);
  console.log(`browser killed: taskbar back after ${await until(true, 3000, 'browser')} ms`);
  console.log(`                new SuperBar in charge ${await until(false, 20000, 'restart')} ms later`);
  for (let i = 0; i < 40 && !app.ended(); i++) await wait(50);
  assert.equal(app.ended(), true, 'the old process is gone');
} catch (error) {
  failed = true;
  console.log(`FAIL ${error.message}`);
} finally {
  // The second SuperBar is not our child any more: ask it to quit the way the UI does.
  const browser = await connect(PORT, 8000).catch(() => undefined);
  const page = browser && (await pageOf(browser, 'dock').catch(() => undefined));
  if (page) await invoke(page, 'dock_intent', { intent: { type: 'quit' } }).catch(() => {});
  await wait(1500);
  console.log(`at the end: taskbar visible ${await taskbar()}, record left ${existsSync(`${DATA}/taskbar-recovery.json`)}`);
  await browser?.close().catch(() => {});
  console.log(readFileSync(`${DATA}/logs/superbar.log`, 'utf8').split('\n').filter((l) => /WARN|ERROR|taskbar|started|stopped/.test(l)).join('\n'));
  child.stdin.end();
}
process.exit(failed ? 1 : 0);
