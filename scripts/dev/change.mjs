/**
 * Pictures of the dock in the middle of turning from one theme into another, slowed down for the camera.
 *   node scripts/dev/change.mjs <out.png> <theme,theme,…> [look]     moments in ms: AT=0,60,120   PORT=5320
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const RATE = 0.04;
const browsers = join(process.env.LOCALAPPDATA, 'ms-playwright');
const executablePath = [
  join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
  join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe'),
].find(existsSync);
const [out = 'change.png', list = 'islands,tide', look = 'wall=dark&mode=dark'] = process.argv.slice(2);
const themes = list.split(',');
const width = Number(process.env.WIDTH ?? 1500);
const height = Number(process.env.HEIGHT ?? 130);
const moments = (process.env.AT ?? '0,50,100,150,200,260,320,400,500').split(',').map(Number);

const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width, height: 800 } });
page.on('pageerror', (error) => console.log(`page: ${error.message}`));
page.on('console', (message) => message.type() === 'error' && console.log(`page: ${message.text()}`));
await page.goto(`http://127.0.0.1:${process.env.PORT ?? 5320}/?theme=${themes[0]}&${look}`);
await page.waitForTimeout(900);
const devtools = await page.context().newCDPSession(page);
await devtools.send('Animation.enable');
const shots = [];
const snap = async (label) => shots.push({ label, data: (await page.screenshot({ clip: { x: 0, y: 800 - height, width, height } })).toString('base64') });
const wear = (theme) =>
  page.evaluate(async (theme) => {
    await window.mock.backend.settings({ type: 'setAppearance', appearance: { ...window.mock.settings.appearance, theme } });
  }, theme);

for (const theme of themes.slice(1)) {
  await wear(theme);
  await page.waitForTimeout(900);
  await wear(themes[themes.indexOf(theme) - 1]);
  await page.waitForTimeout(900);
  await devtools.send('Animation.setPlaybackRate', { playbackRate: RATE });
  const start = await page.evaluate(() => document.timeline.currentTime);
  await wear(theme);
  for (const at of moments) {
    for (;;) {
      const now = await page.evaluate(() => document.timeline.currentTime);
      if (now - start >= at) break;
      await page.waitForTimeout(Math.min(200, (at - now + start) / RATE));
    }
    await snap(`${theme} ${at}`);
  }
  await devtools.send('Animation.setPlaybackRate', { playbackRate: 1 });
  await page.waitForTimeout(900);
  const left = await page.evaluate(() => [document.querySelectorAll('.melt, .ghost, [data-changing]').length, document.getAnimations().length]);
  await snap(`${theme} after, left over: ${left.join(' ')}`);
}
const sheet = await browser.newPage({ viewport: { width, height: 100 } });
await sheet.setContent(
  `<body style="margin:0;background:#222;color:#fff;font:12px sans-serif">${shots.map(({ label, data }) => `<div>${label}</div><img style="display:block" src="data:image/png;base64,${data}">`).join('')}`,
);
await sheet.screenshot({ path: out, fullPage: true });
await browser.close();
console.log(out);
