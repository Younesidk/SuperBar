/**
 * Which functions cost time while an island opens and closes, per theme. Milliseconds per one opening and closing, in the
 * unfinished build: compare themes with each other and with Islands, do not read them as what the app needs.
 *   PORT=5320 node scripts/dev/profile.mjs islands,tide [music]
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs'; import { join } from 'node:path';
const exe = join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
const island = process.argv[3] ?? 'music';
const b = await chromium.launch({ executablePath: exe });
for (const theme of process.argv[2].split(',')) {
  const page = await b.newPage({ viewport: { width: 1720, height: 700 } });
  await page.goto(`http://127.0.0.1:${process.env.PORT ?? 5320}/?theme=${theme}&mode=dark&load`); await page.waitForSelector('.stage .island .row'); await page.waitForTimeout(1200);
  const cdp = await page.context().newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  const click = () => page.evaluate((id) => { const h = [...document.querySelectorAll(`[data-island="${id}"] .hit`)].at(-1), q = h.getBoundingClientRect(); h.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: q.x + 60, clientY: q.y + 30 })); }, island);
  const esc = () => page.evaluate(() => window.mock.signal('escape'));
  await click(); await page.waitForTimeout(600); await esc(); await page.waitForTimeout(600);
  await cdp.send('Profiler.start');
  for (let i = 0; i < 5; i++) { await click(); await page.waitForTimeout(450); await esc(); await page.waitForTimeout(450); }
  const { profile } = await cdp.send('Profiler.stop');
  const self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n])), parent = new Map();
  profile.nodes.forEach((n) => n.children?.forEach((c) => parent.set(c, n.id)));
  const incl = new Map(); let sum = 0;
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i] / 1000; const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/').split('?')[0]}:${n.callFrame.lineNumber + 1}`;
    const n = byId.get(id); if (/^\((idle|program)\)/.test(n.callFrame.functionName)) return; sum += dt;
    self.set(name(n), (self.get(name(n)) ?? 0) + dt);
    const seen = new Set(); for (let k = id; k; k = parent.get(k)) { const s = name(byId.get(k)); if (/ui\/src|themes|design|dock|islands|\.svelte|\.ts/.test(s) && !seen.has(s)) { seen.add(s); incl.set(s, (incl.get(s) ?? 0) + dt); } }
  });
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `   ${(v / 5).toFixed(1).padStart(6)}  ${k}`).join('\n');
  console.log(`${theme}: ${(sum / 5).toFixed(0)} ms of script per open and close\n self\n${top(self, 12)}\n with everything under it\n${top(incl, 26)}`);
  await page.close();
}
await b.close();
