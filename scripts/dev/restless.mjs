/**
 * Opens cards at many widths of the screen and waits for the dock to come to rest. A card whose width depends on how
 * many apps fit beside it, which depends on the card, never does.
 *   node scripts/dev/restless.mjs [theme,theme] [step in px]     PORT=5320, about 40 s per theme
 */
import { chromium } from 'playwright-core';
import { join } from 'node:path';
const executablePath = join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
const browser = await chromium.launch({ executablePath });
const themes = (process.argv[2] ?? 'tide,skyline,facet,arches,comb').split(',');
const step = Number(process.argv[3] ?? 22);
const widths = Array.from({ length: Math.ceil(704 / step) }, (_, i) => 1280 + i * step);
let bad = 0;
await Promise.all(Array.from({ length: 4 }, async (_, k) => {
  for (const theme of themes) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 700 } });
    await page.goto(`http://127.0.0.1:${process.env.PORT ?? 5320}/?theme=${theme}&mode=dark&load`);
    await page.waitForTimeout(700);
    for (const width of widths.filter((_, i) => i % 4 === k)) {
      await page.setViewportSize({ width, height: 700 });
      await page.waitForTimeout(150);
      for (const id of ['music', 'system']) {
        await page.evaluate((id) => document.querySelector(`[data-island=${id}] .hit`).click(), id);
        await page.waitForTimeout(900);
        const [a, b] = await page.evaluate(async () => { const s = () => [...document.querySelectorAll('.island')].map((e) => `${e.dataset.island} ${Math.round(new DOMMatrix(getComputedStyle(e).transform).e)}`).join(); const a = s(); await new Promise((d) => setTimeout(d, 350)); return [a, s()]; });
        if (a !== b) bad++, console.log(theme, width, id, '\n  ', a, '\n  ', b);
        await page.evaluate((id) => document.querySelector(`[data-island=${id}] .hit`).click(), id);
        await page.waitForTimeout(450);
      }
    }
    await page.close();
  }
}));
await browser.close();
process.exitCode = bad ? 1 : 0;
console.log(bad ? `${bad} restless` : 'all come to rest');
