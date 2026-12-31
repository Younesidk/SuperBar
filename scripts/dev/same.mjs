/**
 * Proves that Islands looks and behaves as it did before there were themes: the same page from two servers, compared
 * pixel by pixel, at rest, open and in the middle of a movement, and what both tell Rust (region, reserved space).
 *
 *   git worktree add --detach .dev/base 499195b
 *   (cd .dev/base && npx vite --port 5321 --strictPort)     what it was
 *   npx vite --port 5320 --strictPort                       what it is
 *   node scripts/dev/same.mjs [part of a name]              pictures of any difference go to .dev/guard
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OLD = process.env.OLD ?? 'http://127.0.0.1:5321';
const NEW = process.env.UI ?? 'http://127.0.0.1:5320';
const OUT = '.dev/guard';
const browsers = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const executablePath = [
  join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
  join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe'),
].find(existsSync);

const DARK = 'mode=dark&hue=205&chroma=0.08';
const LIGHT = 'mode=light&hue=48&chroma=0.09';
const PINK = 'mode=dark&hue=335&chroma=0.12';

const hit = (id) => async (page) => {
  const { x, y, width } = await page.locator(`[data-island="${id}"] .hit`).boundingBox();
  await page.mouse.click(x + width - 5, y + 40);
};
const right = (selector) => (page) => page.click(selector, { button: 'right' });
const hover = (selector) => async (page) => {
  await page.hover(selector);
  await page.waitForTimeout(900);
};
const settle = (page) => page.waitForTimeout(650);
const then = (...steps) => async (page) => {
  for (const step of steps) await step(page);
};
const press = (selector, type = 'click', button = 0) => ({ selector, type, button });
const ESC = { signal: 'escape' };
/** Does it and stops everything `ms` later, in one go: between two calls from here, half a movement can pass. */
const act_ = async ({ what, ms }) => {
  if (what.signal) window.mock.signal(what.signal);
  else {
    const el = document.querySelector(what.selector);
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent(what.type, { bubbles: true, cancelable: true, button: what.button, detail: 1, clientX: r.x + 5, clientY: r.y + 5 }));
  }
  if (ms === null) return;
  const halt = () => {
    for (const a of document.getAnimations()) {
      a.pause();
      a.currentTime = ms;
    }
  };
  for (let i = 0; i < 5; i++) await Promise.resolve();
  halt();
  for (let i = 0; i < 3; i++) {
    await new Promise((done) => requestAnimationFrame(done));
    halt();
  }
};
const now = (what) => (page) => page.evaluate(act_, { what, ms: null });
const at = (ms, what) => (page) => page.evaluate(act_, { what, ms });
const card = (id) => press(`[data-island="${id}"] .hit`);
const drag = (selector, dx) => async (page) => {
  const b = await page.locator(selector).first().boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 10 });
  await page.waitForTimeout(500);
};

const ISLANDS = ['music', 'battery', 'load', 'system', 'update'];
const states = {
  'rest dark': [DARK],
  'rest light': [LIGHT],
  'rest pink': [PINK],
  'rest load': [`${DARK}&load`],
  trouble: [`${PINK}&scenario=trouble`],
  'trouble light': [`${LIGHT}&scenario=trouble&load`],
  quiet: [`${LIGHT}&scenario=quiet`],
  many: [`${PINK}&scenario=many`],
  'many open': [`${PINK}&scenario=many`, then((p) => p.click('.app.rest'), settle)],
  spread: [`${DARK}&arrange=spread`],
  'spread open': [`${DARK}&arrange=spread`, then(hit('system'), settle)],
  'narrow 1366': [`${DARK}&width=1366`, null, { width: 1366 }],
  'narrow 1200': [`${DARK}&width=1200`, null, { width: 1200 }],
  'narrow open': [`${DARK}&width=1200`, then(hit('music'), settle), { width: 1200 }],
  '150 %': [`${DARK}&load`, null, { scale: 1.5, width: 1280 }],
  '200 %': [`${LIGHT}`, then(hit('battery'), settle), { scale: 2, width: 1280 }],
  'reduced motion': [DARK, then(hit('system'), settle), { still: true }],
  'reduced motion apps': [LIGHT, then(right('.app.focused'), settle), { still: true }],
  ...Object.fromEntries(
    ISLANDS.flatMap((id) => [
      [`open ${id} dark`, [`${DARK}&load`, then(hit(id), settle)]],
      [`open ${id} light`, [`${LIGHT}&load`, then(hit(id), settle)]],
      [`menu ${id}`, [`${PINK}&load`, then(right(`[data-island="${id}"] .hit`), settle)]],
      [`opening ${id} 50`, [`${DARK}&load&width=2560`, at(50, card(id)), { width: 2560 }]],
      [`opening ${id} 130`, [`${DARK}&load&width=2560`, at(130, card(id)), { width: 2560 }]],
      [`closing ${id} 70`, [`${LIGHT}&load&width=2560`, then(now(card(id)), settle, at(70, ESC)), { width: 2560 }]],
    ]),
  ),
  'app running': [DARK, then(right('.app.running >> nth=1'), settle)],
  'app front': [LIGHT, then(right('.app.focused'), settle)],
  'app windows': [PINK, then(right('.app:has(.seat i + i)'), settle)],
  'app closed': [PINK, then(right('.app.closed'), settle)],
  'dock menu': [DARK, then(right('.start'), settle)],
  'opening app 60': [DARK, at(60, press('.app.focused', 'contextmenu', 2))],
  'opening app 140': [DARK, at(140, press('.app.focused', 'contextmenu', 2))],
  'closing app 80': [DARK, then(now(press('.app.focused', 'contextmenu', 2)), settle, at(80, ESC))],
  'hover app': [DARK, hover('.app >> nth=4')],
  'hover closed': [LIGHT, hover('.app.closed')],
  'hover windows': [DARK, hover('.app:has(.seat i + i)')],
  'hover front': [LIGHT, hover('.app.focused')],
  'hover island': [DARK, hover('[data-island="battery"] .hit')],
  'hover start': [LIGHT, hover('.start')],
  'drag app': [DARK, drag('.app', 120)],
  'drag island': [LIGHT, drag('[data-island="battery"] .cell', -160)],
  'outputs': [DARK, then(hit('system'), settle, (p) => p.click('.output'), settle)],
  'keyboard': [DARK, async (p) => { await p.evaluate(() => window.mock.signal('keyboardFocus')); for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowRight'); await settle(p); }],
  'front moves': [DARK, at(90, press('.app.closed'))],
  'app starts': [LIGHT, then((p) => p.click('.app.closed'), settle, settle)],
  'auto-hide away': [`${DARK}&autohide`, async (p) => { await p.evaluate(() => document.dispatchEvent(new PointerEvent('pointerleave'))); await p.waitForTimeout(2400); }],
};

async function look(browser, base, [query, act, { width = 1920, scale = 1, still = false } = {}]) {
  const page = await browser.newPage({
    viewport: { width, height: 1080 }, deviceScaleFactor: scale, reducedMotion: still ? 'reduce' : 'no-preference',
  });
  page.setDefaultTimeout(8000);
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-31T10:16:20'));
  await page.goto(`${base}/index.html?${query}`, { waitUntil: 'load' });
  await page.waitForSelector('main .island .row');
  await page.evaluate(() => {
    document.body.style.background = 'linear-gradient(90deg, #7a8f86, #28343c)';
    window.said = [];
    const { backend } = window.mock;
    const dock = backend.dock.bind(backend);
    backend.dock = (intent) => (window.said.push(structuredClone(intent)), dock(intent));
  });
  await page.waitForTimeout(700);
  await page.evaluate(() => (window.said.length = 0));
  if (act) await act(page);
  const picture = await page.screenshot({ clip: { x: 0, y: 400, width, height: 680 } });
  const said = await page.evaluate(() => ({ told: { region: window.mock.told.setRegion, reserve: window.mock.told.reserve }, said: window.said }));
  await page.close();
  return { picture, said: JSON.stringify(said), problems };
}

/** Caught in the middle of a movement: drawn between two pixels, and the last message may or may not be out yet. */
const frozen = (name) => /^(opening|closing|front) /.test(name);

/** How many pixels differ, and by how much at most. */
async function compare(browser, a, b) {
  const page = await browser.newPage();
  const result = await page.evaluate(async ([a, b]) => {
    const read = async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const [x, y] = await Promise.all([read(a), read(b)]);
    if (x.data.length !== y.data.length) return { count: -1, most: 255 };
    let count = 0, most = 0, box = [1e9, 1e9, 0, 0];
    for (let i = 0; i < x.data.length; i += 4) {
      const d = Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2]));
      if (d === 0) continue;
      count += 1;
      most = Math.max(most, d);
      const [px, py] = [(i / 4) % x.width, Math.floor(i / 4 / x.width)];
      box = [Math.min(box[0], px), Math.min(box[1], py), Math.max(box[2], px), Math.max(box[3], py)];
    }
    return { count, most, box };
  }, [a.toString('base64'), b.toString('base64')]);
  await page.close();
  return result;
}

const firstDifference = (a, b) => {
  let i = 0;
  while (a[i] === b[i] && i < a.length) i++;
  return `was ...${a.slice(Math.max(0, i - 60), i + 60)}\n        is  ...${b.slice(Math.max(0, i - 60), i + 60)}`;
};
/**
 * Where the window ends up has to be the same. On the way there it may be larger than it was: since the themes came it
 * remembers every shape something is still moving away from. Before, a closing song was cut off at the top.
 */
const saidOf = (name, text) => {
  const { told, said } = JSON.parse(text);
  if (frozen(name)) return JSON.stringify(said[0]);
  return JSON.stringify({ told, said: said.filter((intent) => intent.type !== 'setRegion') });
};

const wanted = process.argv[2] ?? '';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
/** What it was never changes, so it is only looked at once. Delete the folder after changing a state above. */
const KEPT = '.dev/guard-was';
mkdirSync(KEPT, { recursive: true });
async function before(browser, name, again) {
  const file = join(KEPT, name.replace(/\W+/g, '-'));
  if (!again && existsSync(`${file}.json`)) return { picture: readFileSync(`${file}.png`), said: readFileSync(`${file}.json`, 'utf8') };
  const was = await look(browser, OLD, states[name]);
  writeFileSync(`${file}.png`, was.picture);
  writeFileSync(`${file}.json`, was.said);
  return was;
}
const browser = await chromium.launch({ executablePath });
// A page that does not even start would cost eight seconds for every state.
await look(browser, NEW, states['rest dark']);
const queue = Object.keys(states).filter((name) => name.includes(wanted));
const total = queue.length;
let different = 0;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      try {
        // A busy PC can catch a page a frame late. A real difference is there every time.
        let words = '';
        for (let attempt = 0; attempt < 3; attempt++) {
          const [was, is] = await Promise.all([before(browser, name, attempt > 0), look(browser, NEW, states[name])]);
          const { count, most, box } = was.picture.equals(is.picture) ? { count: 0 } : await compare(browser, was.picture, is.picture);
          words = [
            // The graphics card rounds a pixel or two differently from run to run.
            count && !(most <= 2 && (count < 60 || frozen(name))) && `${count} pixels differ, by up to ${most}, in ${box}`,
            saidOf(name, was.said) !== saidOf(name, is.said) && `Rust hears something else\n        ${firstDifference(was.said, is.said)}`,
            is.problems.length && `page: ${is.problems[0]}`,
          ].filter(Boolean).join('\n      ');
          if (!words) break;
          const file = join(OUT, name.replace(/\W+/g, '-'));
          writeFileSync(`${file}-was.png`, was.picture);
          writeFileSync(`${file}-is.png`, is.picture);
        }
        if (words) different += 1;
        console.log(words ? `DIFF  ${name}\n      ${words}` : `same  ${name}`);
      } catch (error) {
        different += 1;
        console.log(`FAIL  ${name}: ${error.message.split('\n')[0]}`);
      }
    }
  }),
);
await browser.close();
console.log(`${total - different} of ${total} the same`);
process.exitCode = different ? 1 : 0;
