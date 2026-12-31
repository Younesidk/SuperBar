/**
 * Whether everything that moves in an opening or a closing moves on the graphics card. What the browser has to move by
 * itself comes a frame later than the rest: at full speed the contents of a card then run up to 50 px behind its edge.
 * No picture in slow motion shows that. The usual reason: two animations of the same property on one element.
 *   PORT=5320 node scripts/dev/together.mjs [themes]
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const executablePath = join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
const list = (process.argv[2] ?? 'islands,tide,skyline,facet,arches,comb').split(',');
/** The bits of `compositeFailed`, from Chromium's compositor_animations.h. */
const NOTHING_TO_SEE = 1 << 17;
const WHY = { 3: 'timing', 4: 'adds to another one', 5: 'has no layer', 6: 'two of one property', 7: 'offset path', 10: 'transform not possible', 13: 'property not possible' };
let bad = 0;
for (const theme of list) {
  const browser = await chromium.launch({ executablePath: existsSync(executablePath) ? executablePath : undefined });
  const page = await browser.newPage({ viewport: { width: 1920, height: 900 } });
  page.setDefaultTimeout(30000);
  await page.goto(`http://127.0.0.1:${process.env.PORT ?? 5320}/?theme=${theme}&wall=dark&mode=dark&load&update`);
  await page.waitForSelector('.stage .island .row');
  await page.waitForTimeout(900);
  const press = (selector, type, nth = 0) =>
    page.evaluate(
      ([selector, type, nth]) => {
        const el = [...document.querySelectorAll(`.stage > .scope:not(.ghost) ${selector}`)][nth];
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: type === 'click' ? 0 : 2, detail: 1, clientX: r.x + 5, clientY: r.y + 5 }));
      },
      [selector, type, nth],
    );
  const esc = () => page.evaluate(() => window.mock.signal('escape'));
  const moves = {
    ...Object.fromEntries(['music', 'system', 'battery', 'load', 'update'].map((id) => [id, () => press(`[data-island="${id}"] .hit`, 'click')])),
    menu: () => press('[data-island="music"] .hit', 'contextmenu'),
    app: () => press("[data-part='app']", 'contextmenu', 2),
    'app to app': () => press("[data-part='app']", 'contextmenu', 0),
  };
  const found = new Map();
  for (const [name, move] of Object.entries(moves)) {
    for (const way of name === 'app' ? ['opening'] : name === 'app to app' ? ['going', 'closing'] : ['opening', 'closing']) {
      await browser.startTracing(page, { categories: ['blink.animations', 'devtools.timeline', 'disabled-by-default-devtools.timeline'] });
      await (way === 'closing' ? esc() : move());
      await page.waitForTimeout(260);
      const { traceEvents } = JSON.parse((await browser.stopTracing()).toString());
      await page.waitForTimeout(500);
      const names = new Map();
      for (const { name: kind, args, id2 } of traceEvents) {
        const data = args?.data;
        if (kind === 'Animation' && data?.nodeName) names.set(id2.local, data.nodeName.replace(/ ?svelte-\w+/g, ''));
        const failed = data?.compositeFailed;
        if (kind !== 'Animation' || !failed || failed & NOTHING_TO_SEE) continue;
        const why = Object.entries(WHY).filter(([bit]) => failed & (1 << bit)).map(([, text]) => text);
        const key = `${names.get(id2.local) ?? '?'}: ${why.join(', ') || failed}${data.unsupportedProperties ? ` (${data.unsupportedProperties})` : ''}`;
        const all = found.get(key) ?? new Set();
        found.set(key, all.add(`${name} ${way}`));
      }
    }
  }
  console.log(`\n${theme}: ${found.size === 0 ? 'everything moves together' : ''}`);
  for (const [key, when] of [...found].sort((a, b) => b[1].size - a[1].size)) console.log(`   ${key.slice(0, 160)}\n        ${[...when].join(', ')}`);
  bad += found.size;
  await browser.close();
}
