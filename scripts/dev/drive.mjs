/**
 * Starts the real app in a private profile and drives its pages through WebView2's debugging port.
 *
 *   import { launch } from '../scripts/dev/drive.mjs';
 *   const app = await launch({ exe, data });          // the Windows taskbar stays, unless `hideTaskbar: true`
 *   const dock = await app.page('dock');
 *   ... app.shot('C:/x.png', { x, y, width, height }) ...
 *   await app.stop();
 *
 * It only ever stops the process it started.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const powershell = (script) =>
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8' }).trim();

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** A picture of the real screen, in physical pixels. */
export function shot(file, area) {
  const path = resolve(file);
  mkdirSync(resolve(path, '..'), { recursive: true });
  const { x = 0, y = 0, width = 1920, height = 1080 } = area ?? {};
  powershell(`Add-Type -AssemblyName System.Drawing
    Add-Type '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetProcessDPIAware();' -Name D -Namespace W
    [void][W.D]::SetProcessDPIAware()
    $b = New-Object Drawing.Bitmap ${width}, ${height}; $g = [Drawing.Graphics]::FromImage($b)
    $g.CopyFromScreen(${x}, ${y}, 0, 0, $b.Size); $b.Save('${path.replaceAll("'", "''")}'); $g.Dispose(); $b.Dispose()`);
  return path;
}

/** Esc on the real keyboard: with an island open it is a hotkey of Windows, not a key of the page. */
export function pressEscape() {
  powershell(`Add-Type '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, System.UIntPtr extra);' -Name K -Namespace W
    [W.K]::keybd_event(27, 1, 0, [UIntPtr]::Zero); [W.K]::keybd_event(27, 1, 2, [UIntPtr]::Zero)`);
}

export async function connect(port, timeout = 15000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch (error) {
      if (Date.now() > end) throw error;
      await wait(150);
    }
  }
}

/** The dock (`dock`) or the Control Center (`control`), once it exists. */
export async function pageOf(browser, which, timeout = 10000) {
  const wanted = (url) => url.startsWith('http://tauri.localhost') && url.includes('control.html') === (which === 'control');
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const page = browser.contexts().flatMap((c) => c.pages()).find((p) => wanted(p.url()));
    if (page) return page;
    await wait(100);
  }
  throw new Error(`the ${which} page did not appear`);
}

export async function launch({ exe, data, port = 9333, args = [], env = {}, hideTaskbar = false }) {
  if (!existsSync(exe)) throw new Error(`${exe} does not exist`);
  mkdirSync(data, { recursive: true });
  const child = spawn(resolve(exe), args, {
    env: {
      ...process.env,
      SUPERBAR_DATA_DIR: resolve(data),
      ...(hideTaskbar ? {} : { SUPERBAR_KEEP_TASKBAR: '1' }),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
      ...env,
    },
    stdio: 'ignore',
  });
  let ended = false;
  child.on('exit', () => (ended = true));
  // A script that fails halfway must not leave an app behind.
  process.on('exit', () => ended || child.kill());
  const browser = await connect(port);
  return {
    pid: child.pid,
    browser,
    page: (which) => pageOf(browser, which),
    shot,
    ended: () => ended,
    /** The orderly way out first, by force only if that does not work. */
    async stop() {
      const page = browser.contexts().flatMap((c) => c.pages())[0];
      await page?.evaluate(() => window.__TAURI_INTERNALS__.invoke('dock_intent', { intent: { type: 'quit' } })).catch(() => {});
      for (let i = 0; i < 40 && !ended; i++) await wait(50);
      const clean = ended;
      if (!ended) child.kill();
      await browser.close().catch(() => {});
      return clean;
    },
  };
}
