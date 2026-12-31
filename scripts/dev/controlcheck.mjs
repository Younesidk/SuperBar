/**
 * The Control Center in the real app: opened from the dock, changing things live, gone when it is closed.
 *   node scripts/dev/controlcheck.mjs <superbar.exe> [folder for pictures]
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './drive.mjs';

const [exe, out] = process.argv.slice(2);
if (!exe) throw new Error('Which exe?');
const data = '.dev/data-control';
rmSync(data, { recursive: true, force: true });

const powershell = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();
const settings = () => JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8'));
const children = (pid) =>
  Number(powershell(`$all = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId; $n = 0; $q = @(${pid}); while ($q) { $k = @($all | Where-Object { $q -contains $_.ParentProcessId } | ForEach-Object ProcessId); $n += $k.Count; $q = $k }; $n`));
const closeWindow = () =>
  powershell(`Add-Type 'using System; using System.Runtime.InteropServices; public static class C { [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l); }'
    [C]::PostMessage([C]::FindWindow([NullString]::Value, 'SuperBar Control Center'), 0x10, 0, 0)`);

const app = await launch({ exe, data, port: 9341 });
const done = (text) => console.log(`ok    ${text}`);
try {
  const dock = await app.page('dock');
  await dock.waitForSelector('.island .row');
  await dock.waitForTimeout(800);
  const before = children(app.pid);

  const open = async () => {
    const start = Date.now();
    await dock.evaluate(() => window.__TAURI_INTERNALS__.invoke('dock_intent', { intent: { type: 'openControlCenter', section: null } }));
    const page = await app.page('control');
    await page.waitForSelector('[role=tab]');
    return [page, Date.now() - start];
  };
  let [page, ms] = await open();
  const trouble = [];
  page.on('console', (m) => m.type() === 'error' && trouble.push(m.text()));
  page.on('pageerror', (e) => trouble.push(e.message));
  done(`opens (${ms} ms until its tabs are there)`);
  await page.waitForTimeout(600);

  for (const tab of await page.getByRole('tab').all()) {
    await tab.click();
    await page.waitForTimeout(350);
    assert.equal(await tab.getAttribute('aria-selected'), 'true');
    if (out) await page.screenshot({ path: join(out, `control-${(await tab.innerText()).trim().toLowerCase()}.png`) });
  }
  done('every section opens');

  const surface = () => dock.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--surface'));
  await page.getByRole('tab', { name: 'Appearance' }).click();
  for (const mode of ['Light', 'Dark']) {
    const old = await surface();
    await page.getByRole('radio', { name: mode, exact: true }).click();
    await dock.waitForTimeout(300);
    if (mode === 'Light') assert.notEqual(await surface(), old);
    // Written a little later, so that dragging a slider is not a hundred files.
    await dock.waitForTimeout(900);
    assert.equal(settings().appearance.mode, mode.toLowerCase());
  }
  done('light and dark change the dock at once and are saved');

  await page.getByRole('tab', { name: 'Islands' }).click();
  const system = page.getByRole('switch', { name: /System/ }).first();
  await system.click();
  await dock.waitForTimeout(700);
  assert.equal(await dock.locator('[data-island="system"]').count(), 0);
  await system.click();
  await dock.waitForTimeout(700);
  assert.equal(await dock.locator('[data-island="system"]').count(), 1);
  done('switching an island off and on is seen in the dock');
  assert.deepEqual(trouble, []);

  closeWindow();
  await dock.waitForTimeout(1500);
  assert.equal(app.browser.contexts().flatMap((c) => c.pages()).filter((p) => p.url().includes('control.html')).length, 0);
  assert.ok(children(app.pid) <= before, 'no process stays behind');
  assert.equal(app.ended(), false);
  done('closing it removes the window and its process, the dock stays');

  [page, ms] = await open();
  done(`opens again (${ms} ms)`);
} catch (error) {
  console.log(`FAIL  ${error.stack.split('\n').slice(0, 6).join('\n      ')}`);
  process.exitCode = 1;
} finally {
  console.log((await app.stop()) ? 'ok    quits by itself' : 'FAIL  had to be ended by force');
}
