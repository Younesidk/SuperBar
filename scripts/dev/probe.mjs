/** Opens one page and prints what goes wrong in it: node scripts/dev/probe.mjs "index.html?mode=dark" [picture.png] */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const browsers = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const executablePath = [
  join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
  join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe'),
].find(existsSync);
const [path = 'index.html', picture] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.log('error', e.stack?.split('\n').slice(0, 6).join('\n')));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text().slice(0, 400)));
page.on('requestfailed', (r) => console.log('failed', r.url()));
await page.goto(`${process.env.UI ?? 'http://127.0.0.1:5320'}/${path}`);
await page.waitForTimeout(1500);
console.log('islands', await page.locator('.island .row').count());
if (picture) await page.screenshot({ path: picture });
await browser.close();
