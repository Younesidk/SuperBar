/**
 * How many apps every theme has room for next to all the islands, closed and with the music open. Says "11+8" when 11 are
 * in sight and 8 behind the sign for more.
 *   PORT=5320 node scripts/dev/fits.mjs [themes] [apps,apps]
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const executablePath = join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
const [list = 'islands,tide,skyline,facet,arches,comb', counts = '10,19'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: existsSync(executablePath) ? executablePath : undefined });
const widths = [1366, 1536, 1720, 1920, 2560];
for (const apps of counts.split(',')) {
  console.log(`\n${apps} apps`.padEnd(12), ...widths.map((w) => `${w}`.padStart(9)), '   |', ...widths.map((w) => `${w} music`.padStart(11)));
  const rows = await Promise.all(
    list.split(',').map(async (theme) => {
      const page = await browser.newPage({ viewport: { width: 2560, height: 700 } });
      page.setDefaultTimeout(30000);
      await page.goto(`http://127.0.0.1:${process.env.PORT ?? 5320}/?theme=${theme}&apps=${apps}&load&update`);
      await page.waitForSelector('.stage .island .row');
      const count = () =>
        page.evaluate(() => {
          const all = document.querySelector('.stage > .scope:not(.ghost)');
          const seen = [...all.querySelectorAll('[data-part=app]')].filter((el) => el.checkVisibility({ opacityProperty: true }) && !el.closest('[inert]')).length;
          const more = all.querySelector('[data-part=more]')?.textContent.trim() ?? '';
          return `${seen}${more}`;
        });
      const [closed, open] = [[], []];
      for (const [to, into] of [[false, closed], [true, open]]) {
        if (to) await page.evaluate(() => [...document.querySelectorAll('[data-island="music"] .hit')].at(-1).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })));
        for (const width of widths) {
          await page.setViewportSize({ width, height: 700 });
          await page.waitForTimeout(900);
          into.push(await count());
        }
      }
      return [theme.padEnd(11), ...closed.map((c) => c.padStart(9)), '   |', ...open.map((c) => c.padStart(11))].join(' ');
    }),
  );
  console.log(rows.join('\n'));
}
await browser.close();
