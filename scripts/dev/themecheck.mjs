/**
 * What every theme has to get right, measured in pictures of the real dock with invented data:
 *   cut       something is drawn where the window does not exist, so Windows would cut it off
 *   dead      the window exists where nothing is, so a click on the desktop would be lost
 *   outside   words stand over the edge of the shape they belong to
 *   contrast  words that are too weak against what is behind them (WCAG AA)
 *   moving    something still moves when everything should be at rest
 *   covered   the middle of a button does not belong to it, so a click lands on something else
 * at rest, open, in the middle of every movement and while the dock turns into another theme.
 *
 *   node scripts/dev/themecheck.mjs [theme,theme|all] [part of a state's name]     PORT=5320, pictures in .dev/themecheck
 *
 * With SHEETS=<folder> every state is also photographed on a desktop and put on sheets, for eyes instead of numbers.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const BASE = `http://127.0.0.1:${process.env.PORT ?? 5320}`;
const OUT = '.dev/themecheck';
const SHEETS = process.env.SHEETS;
const ON_A_SHEET = 7;
const AT_ONCE = 5;
const browsers = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const executablePath = [
  join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
  join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe'),
].find(existsSync);

const DARK = 'mode=dark&hue=205&chroma=0.08&load';
const LIGHT = 'mode=light&hue=48&chroma=0.09&load';
const PINK = 'mode=dark&hue=335&chroma=0.12&load';
const GREY = 'mode=light&hue=none&load';
const HEIGHT = 700;

/** Does something in the page and, with `ms`, stops everything that long after it. */
const act = async (page, what, ms = null) => {
  await page.evaluate(
    async ({ what, ms }) => {
      // While the picture stands still, so does everything that waits for the end of the movement.
      if (ms !== null) window.slower = 1000;
      if (what.signal) window.mock.signal(what.signal);
      else {
        const el = [...document.querySelectorAll(`.stage > .scope:not(.ghost) ${what.selector}`)].at(what.nth ?? 0);
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent(what.type, { bubbles: true, cancelable: true, button: what.type === 'contextmenu' ? 2 : 0, detail: 1, clientX: r.x + 5, clientY: r.y + 5 }));
      }
      if (ms === null) return;
      const halt = () => {
        for (const a of document.getAnimations()) {
          a.pause();
          a.currentTime = ms;
        }
      };
      for (let i = 0; i < 6; i++) await Promise.resolve();
      halt();
      for (let i = 0; i < 3; i++) {
        await new Promise((done) => requestAnimationFrame(done));
        halt();
      }
    },
    { what, ms },
  );
  if (ms === null) await page.waitForTimeout(900);
};
const card = (id) => ({ selector: `[data-island="${id}"] .hit`, type: 'click' });
const menu = (id) => ({ selector: `[data-island="${id}"] .hit`, type: 'contextmenu' });
const app = (nth) => ({ selector: `[data-part='app']`, type: 'contextmenu', nth });
const start = { selector: `[data-part='start']`, type: 'contextmenu' };
const more = { selector: `[data-part='more']`, type: 'click' };
const ESC = { signal: 'escape' };
const hover = (selector, nth = 0) => async (page) => {
  const b = await page.locator(`.stage > .scope:not(.ghost) ${selector}`).nth(nth).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 3 });
  await page.waitForTimeout(1000);
};
const drag = (selector, nth, dx) => async (page) => {
  const b = await page.locator(`.stage > .scope:not(.ghost) ${selector}`).nth(nth).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 8 });
  await page.waitForTimeout(700);
};

/** name: [look, what happens, page, `moving` when it is caught in a movement] */
const states = {
  'rest dark': [DARK], 'rest light': [LIGHT], 'rest pink': [PINK], 'rest grey': [GREY],
  trouble: [`${LIGHT}&scenario=trouble`], quiet: [`${DARK}&scenario=quiet`],
  '1 app': [`${DARK}&apps=1`], '8 apps': [`${LIGHT}&apps=8`], '30 apps': [`${PINK}&apps=30`], '30 apps wide': [`${DARK}&apps=30&width=2560`, null, { width: 2560 }],
  ...Object.fromEntries(['apps', 'music', 'battery', 'load', 'system'].map((id) => [`only ${id}`, [`${DARK}&islands=${id}`]])),
  spread: [`${LIGHT}&arrange=spread`], 'narrow 1200': [`${DARK}&width=1200`, null, { width: 1200 }],
  '150 %': [DARK, null, { scale: 1.5, width: 1536 }], '200 %': [LIGHT, (p) => act(p, card('system')), { scale: 2, width: 1536 }],
  // The size of the dock is a zoom of its page, 0.9 and 1.2, and edges fall between the pixels.
  'size small': [LIGHT, (p) => act(p, card('music')), { scale: 0.9, width: 2130 }], 'size large': [PINK, (p) => act(p, app(2)), { scale: 1.2, width: 1600 }],
  ...Object.fromEntries(
    ['music', 'battery', 'load', 'system', 'update'].flatMap((id) => [
      [`open ${id} dark`, [DARK, (p) => act(p, card(id))]],
      [`open ${id} light`, [LIGHT, (p) => act(p, card(id))]],
      [`menu ${id}`, [PINK, (p) => act(p, menu(id))]],
      [`opening ${id} 60`, [DARK, (p) => act(p, card(id), 60), {}, true]],
      [`opening ${id} 150`, [DARK, (p) => act(p, card(id), 150), {}, true]],
      [`closing ${id} 80`, [LIGHT, async (p) => (await act(p, card(id)), act(p, ESC, 80)), {}, true]],
    ]),
  ),
  'app first': [DARK, (p) => act(p, app(0))], 'app front': [LIGHT, (p) => act(p, app(2))], 'app last': [PINK, (p) => act(p, app(-1))],
  'app menu closed': [LIGHT, (p) => act(p, app(5))], 'dock menu': [DARK, (p) => act(p, start)], 'more apps': [`${LIGHT}&apps=34`, (p) => act(p, more)],
  'app opening 60': [DARK, (p) => act(p, app(2), 60), {}, true], 'app opening 150': [DARK, (p) => act(p, app(2), 150), {}, true],
  'app closing 80': [DARK, async (p) => (await act(p, app(2)), act(p, ESC, 80)), {}, true],
  'hover windows': [DARK, hover(`[data-part='app'][data-windows]`)], 'hover name': [LIGHT, hover(`[data-part='app']:not([data-windows])`)],
  'drag app': [DARK, drag(`[data-part='app']`, 1, 130), {}, true], 'drag island': [LIGHT, drag(`[data-island='battery'] [data-part='row']`, 0, -150), {}, true],
  'reduced motion': [DARK, (p) => act(p, card('music')), { still: true }],
  keyboard: [LIGHT, async (p) => { await p.evaluate(() => window.mock.signal('keyboardFocus')); for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowRight'); await p.waitForTimeout(500); }],
};

/** Reads a picture and says what is wrong with it. Runs in a page, because that is where the PNG decoder is. */
const judge = async ({ whole, bare, rects, words, scale, near, foot, moving }) => {
  const read = async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height);
  };
  const { data, width, height } = await read(whole);
  // A shadow is never this strong.
  const drawn = (i) => data[i * 4 + 3] > 140;
  const inside = new Uint8Array(width * height);
  for (const r of rects)
    for (let y = Math.max(0, Math.round(r.y * scale)); y < Math.min(height, (r.y + r.height) * scale); y++)
      inside.fill(1, y * width + Math.max(0, Math.round(r.x * scale)), y * width + Math.min(width, Math.round((r.x + r.width) * scale)));
  const marks = { cut: [], dead: [] };
  for (let i = 0; i < inside.length; i++) if (!inside[i] && drawn(i)) marks.cut.push(i);
  if (!moving) {
    // How many drawn pixels there are above and to the left of every pixel: tells at once whether any is near.
    const sums = new Uint32Array((width + 1) * (height + 1));
    for (let y = 0; y < height; y++) for (let x = 0, row = 0; x < width; x++) {
      row += drawn(y * width + x) ? 1 : 0;
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1] + row;
    }
    const some = (l, t, r, b) => {
      [l, t, r, b] = [Math.max(0, l), Math.max(0, t), Math.min(width, r), Math.min(height, b)].map(Math.round);
      return sums[b * (width + 1) + r] - sums[t * (width + 1) + r] - sums[b * (width + 1) + l] + sums[t * (width + 1) + l] > 0;
    };
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (inside[i] && data[i * 4 + 3] < 10 && !some(x - near.x * scale, y - (near.y + foot) * scale, x + near.x * scale, y + near.y * scale)) marks.dead.push(i);
    }
  }
  const problems = [];
  const where = (list) => {
    const xs = list.map((i) => i % width), ys = list.map((i) => Math.floor(i / width));
    const low = (a) => a.reduce((m, v) => Math.min(m, v), Infinity), high = (a) => a.reduce((m, v) => Math.max(m, v), 0);
    return `${list.length} px in x ${Math.round(low(xs) / scale)}–${Math.round(high(xs) / scale)}, y ${Math.round(low(ys) / scale)}–${Math.round(high(ys) / scale)}`;
  };
  if (marks.cut.length > 6 * scale * scale) problems.push(`cut: ${where(marks.cut)}`);
  if (marks.dead.length > 40 * scale * scale) problems.push(`dead: ${where(marks.dead)}`);

  if (bare) {
    const ground = await read(bare);
    const linear = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const light = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    for (const { text, x, y, w, h, colour, large } of words) {
      const [ink, alpha = 1] = [colour.slice(0, 3), colour[3]];
      let out = 0, count = 0, worst = 21;
      const seen = new Map();
      for (let py = Math.round((y + h * 0.2) * scale); py < (y + h * 0.8) * scale; py += 2)
        for (let px = Math.round((x + 1) * scale); px < (x + w - 1) * scale; px += 2) {
          if (px < 0 || py < 0 || px >= width || py >= height) continue;
          const i = (py * width + px) * 4;
          count++;
          if (ground.data[i + 3] < 200) { out++; continue; }
          const key = `${ground.data[i]} ${ground.data[i + 1]} ${ground.data[i + 2]}`;
          seen.set(key, (seen.get(key) ?? 0) + 1);
        }
      if (count === 0) continue;
      if (out > count * 0.02) { problems.push(`outside: “${text}” at x ${Math.round(x)}, y ${Math.round(y)}`); continue; }
      for (const [key, n] of seen) {
        // A line of one pixel or the edge of a picture behind a letter is not its ground.
        if (n < count * 0.12) continue;
        const back = key.split(' ').map(Number);
        const front = ink.map((v, k) => v * alpha + back[k] * (1 - alpha));
        const [a, b] = [light(front), light(back)].sort((p, q) => q - p);
        worst = Math.min(worst, (a + 0.05) / (b + 0.05));
      }
      if (worst < (large ? 3 : 4.5) - 0.05) problems.push(`contrast: “${text}” ${worst.toFixed(2)}`);
    }
  }
  if (!marks.cut.length && !marks.dead.length) return { problems };
  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#9ab';
  pen.fillRect(0, 0, width, height);
  pen.drawImage(await createImageBitmap(new ImageData(data, width, height)), 0, 0);
  pen.fillStyle = 'rgb(255 0 0 / 0.8)';
  for (const i of marks.cut) pen.fillRect(i % width, Math.floor(i / width), 1, 1);
  pen.fillStyle = 'rgb(0 60 255 / 0.5)';
  for (const i of marks.dead) pen.fillRect(i % width, Math.floor(i / width), 1, 1);
  const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { problems, picture: btoa(text) };
};

/** All words on the dock that can be seen, where they are and in which colour. */
const wordsOf = () => {
  const found = [];
  const walk = document.createTreeWalker(document.querySelector('.stage > .scope:not(.ghost)'), NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    const text = node.nodeValue.trim();
    const el = node.parentElement;
    if (!text || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.closest('[data-part=names]:not(:has([data-part=windows])) .tab:not(.shown)')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    let [l, t, r, b] = [Infinity, Infinity, 0, 0];
    for (const box of range.getClientRects()) [l, t, r, b] = [Math.min(l, box.left), Math.min(t, box.top), Math.max(r, box.right), Math.max(b, box.bottom)];
    // What an ancestor cuts off is not there.
    let opacity = 1;
    for (let up = el; up && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up);
      opacity *= Number(style.opacity);
      if (style.overflow === 'visible') continue;
      const box = up.getBoundingClientRect();
      [l, t, r, b] = [Math.max(l, box.left), Math.max(t, box.top), Math.min(r, box.right), Math.min(b, box.bottom)];
    }
    // Switched off, or on its way out.
    if (r - l < 3 || b - t < 3 || opacity < 0.5 || el.closest('[disabled], .missing')) continue;
    const style = getComputedStyle(el);
    const paint = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    paint.fillStyle = style.color;
    paint.fillRect(0, 0, 1, 1);
    const [cr, cg, cb, ca] = paint.getImageData(0, 0, 1, 1).data;
    const size = Number.parseFloat(style.fontSize);
    found.push({ text: text.slice(0, 30), x: l, y: t, w: r - l, h: b - t, colour: [cr, cg, cb, (ca / 255) * opacity], large: size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 700) });
  }
  return found;
};

/** Buttons and sliders whose middle is under something else; for an app it is the whole icon. With a card open, only the ones on it. */
const coveredOf = () => {
  const dock = document.querySelector('.stage > .scope:not(.ghost)');
  const root = dock.querySelector("[data-open] [data-part='card']") ?? dock;
  /** Scrolled out of sight. */
  const away = (el, x, y) => {
    for (let up = el.parentElement; up && up !== dock; up = up.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(up).overflow)) continue;
      const box = up.getBoundingClientRect();
      if (x < box.left || y < box.top || x > box.right || y > box.bottom) return true;
    }
    return false;
  };
  return [...root.querySelectorAll("button:not(.hit), a, [role='slider']")]
    .filter((el) => !el.closest('[inert]') && !el.disabled && el.checkVisibility({ visibilityProperty: true }))
    .flatMap((el) => {
      const icon = el.querySelector(":scope > [data-part='icon'], :scope > [data-part='glyph']");
      const { x, y, width, height } = (icon ?? el).getBoundingClientRect();
      const reach = icon ? 0.45 : 0;
      for (const [dx, dy] of reach ? [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]] : [[0, 0]]) {
        const [px, py] = [x + width * (0.5 + dx * reach), y + height * (0.5 + dy * reach)];
        if (width < 2 || px < 0 || py < 0 || px > innerWidth || py > innerHeight || away(el, px, py)) continue;
        const top = document.elementFromPoint(px, py);
        if (!top || !el.contains(top)) return [`${(el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 30)} by ${top?.dataset.part ?? top?.className ?? 'nothing'}`];
      }
      return [];
    });
};

const browser = await chromium.launch({ executablePath });
const lab = await browser.newPage();
mkdirSync(OUT, { recursive: true });

/** One strip per picture, only as high as the dock in it, and the state's name in the corner. */
const paste = async (strips) => {
  const images = await Promise.all(strips.map(async ({ data }) => createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())));
  const W = 1920, heights = images.map((image) => Math.round((image.height * Math.min(1, W / image.width))));
  const canvas = new OffscreenCanvas(W, heights.reduce((sum, h) => sum + h + 4, 0));
  const ink = canvas.getContext('2d');
  ink.font = '600 15px Outfit, sans-serif';
  let y = 0;
  images.forEach((image, i) => {
    const width = Math.min(W, image.width);
    ink.drawImage(image, (W - width) / 2, y, width, heights[i]);
    ink.fillStyle = '#000';
    ink.fillRect(0, y, ink.measureText(strips[i].name).width + 16, 24);
    ink.fillStyle = '#fff';
    ink.fillText(strips[i].name, 8, y + 17);
    y += heights[i] + 4;
  });
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
};
const taken = new Map();

/** The same moment once more, with a desktop behind it. */
async function photograph(page, theme, name, rects) {
  await page.evaluate(async () => {
    if (document.getElementById('wall')) return;
    const { paint } = await import('/playground/walls.ts');
    const look = new URLSearchParams(location.search);
    const wall = look.get('hue') === '335' ? 'neon' : look.get('hue') === 'none' ? 'busy' : look.get('mode') === 'light' ? 'light' : 'dark';
    const canvas = Object.assign(document.createElement('canvas'), { id: 'wall' });
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:-1';
    paint(canvas, wall, innerWidth, innerHeight);
    document.body.prepend(canvas);
  });
  const top = Math.max(0, Math.min(HEIGHT - 90, ...rects.map((r) => r.y)) - 12);
  const data = await page.screenshot({ clip: { x: 0, y: top, width: page.viewportSize().width, height: HEIGHT - top } });
  await page.evaluate(() => document.getElementById('wall').remove());
  if (!taken.has(theme)) taken.set(theme, []);
  taken.get(theme).push({ name, data: data.toString('base64') });
}

/** While something moves the window keeps some room to spare. On a busy computer that can last into the picture, so look twice. */
async function verdict(page, name, look) {
  const problems = await seen(page, name, look);
  if (look.moving || !problems.some((p) => p.startsWith('dead'))) return problems;
  await page.waitForTimeout(1500);
  if (SHEETS) taken.get(name.split(' ')[0]).pop();
  return seen(page, name, look);
}

async function seen(page, name, { scale = 1, moving = false, near }) {
  const clip = { x: 0, y: 0, width: page.viewportSize().width, height: HEIGHT };
  const whole = (await page.screenshot({ clip, omitBackground: true })).toString('base64');
  const rects = await page.evaluate(() => window.mock.told.setRegion?.rects ?? []);
  let words = [], bare = null, still = 0;
  if (!moving) {
    still = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
    words = await page.evaluate(wordsOf);
    const style = await page.addStyleTag({ content: '.scope * { color: transparent !important; caret-color: transparent !important; } .scope svg, .scope img { visibility: hidden !important; }' });
    bare = (await page.screenshot({ clip, omitBackground: true })).toString('base64');
    await style.evaluate((el) => el.remove());
  }
  // The window is 680 high and stands on the lower edge of the screen, like this page.
  const down = rects.map((r) => ({ ...r, y: r.y + HEIGHT - 680 }));
  const { problems, picture } = await lab.evaluate(judge, { whole, bare, rects: down, words, scale, near, foot: near.foot, moving });
  if (still) problems.push(`moving: ${still} animations at rest`);
  if (SHEETS) await photograph(page, name.split(' ')[0], name, down);
  const covered = moving ? [] : await page.evaluate(coveredOf);
  if (covered.length) problems.push(`covered: ${covered.length}, such as ${covered.slice(0, 3).join('; ')}`);
  if (picture && problems.length) writeFileSync(join(OUT, `${name.replace(/\W+/g, '-')}.png`), Buffer.from(picture, 'base64'));
  return problems;
}

async function open(query, { width = 1920, scale = 1, still = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height: HEIGHT }, deviceScaleFactor: scale, reducedMotion: still ? 'reduce' : 'no-preference' });
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(`error: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && errors.push(`error: ${message.text()}`));
  await page.addInitScript(() => {
    const later = window.setTimeout.bind(window);
    window.slower = 1;
    window.setTimeout = (run, ms = 0, ...rest) => later(run, ms * window.slower, ...rest);
  });
  await page.goto(`${BASE}/?${query}`, { waitUntil: 'load' });
  await page.waitForSelector('.stage .island .row');
  await page.waitForTimeout(800);
  return { page, errors };
}
/** How far from a drawn pixel the window may reach: what the theme says its shadows need, and a little. */
const nearOf = (page) =>
  page.evaluate(async () => {
    const { loadTheme } = await import('/src/themes/index.ts');
    const { shade, bottom } = (await loadTheme(document.querySelector('.stage > .scope').dataset.theme)).geometry;
    return { x: shade.side + 8, y: shade.top + 8, foot: bottom + 2 };
  });

const probe = await open('');
const ids = await probe.page.evaluate(async () => [...(await import('/src/themes/index.ts')).themes.keys()]);
await probe.page.close();
const wantedThemes = !process.argv[2] || process.argv[2] === 'all' ? ids : process.argv[2].split(',');
const wanted = process.argv[3] ?? '';

const jobs = [];
for (const theme of wantedThemes)
  for (const [name, [look, does, size = {}, moving = false]] of Object.entries(states))
    if (name.includes(wanted))
      jobs.push([`${theme}: ${name}`, async () => {
        const { page, errors } = await open(`theme=${theme}&${look}`, size);
        try {
          const near = await nearOf(page);
          if (does) await does(page);
          return [...errors, ...(await verdict(page, `${theme} ${name}`, { scale: size.scale, moving, near }))];
        } finally {
          await page.close();
        }
      }]);
// Into this theme from every other one that is looked at, caught on the way.
for (const [i, theme] of wantedThemes.entries())
  if ('changing'.includes(wanted) || wanted.startsWith('chang'))
    jobs.push([`${theme}: changing`, async () => {
      const from = wantedThemes.length > 1 ? wantedThemes.at(i - 1) : theme === 'islands' ? ids[1] : 'islands';
      if (!from) return [];
      const { page, errors } = await open(`theme=${from}&${DARK}`);
      try {
        const problems = [];
        const near = await nearOf(page);
        const devtools = await page.context().newCDPSession(page);
        await devtools.send('Animation.enable');
        const wear = (id) => page.evaluate((theme) => {
          const { backend, settings } = window.mock;
          return backend.settings({ type: 'setAppearance', appearance: { ...settings.appearance, theme } });
        }, id);
        // Once, so that it is loaded.
        await wear(theme), await page.waitForTimeout(900), await wear(from), await page.waitForTimeout(900);
        await devtools.send('Animation.setPlaybackRate', { playbackRate: 0.05 });
        await page.evaluate(() => (window.slower = 20));
        await wear(theme);
        for (let k = 0; k < 6; k++) {
          await page.waitForTimeout(900);
          for (const problem of await verdict(page, `${theme} changing ${k}`, { moving: true, near })) problems.push(`moment ${k}: ${problem}`);
        }
        return [...errors, ...problems];
      } finally {
        await page.close();
      }
    }]);

let bad = 0, done = 0;
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const [name, run] = job;
      let problems;
      try {
        problems = await run();
      } catch (error) {
        problems = [`could not be done: ${String(error.message).split('\n')[0]}`];
      }
      done++;
      if (problems.length === 0) continue;
      bad++;
      console.log(`BAD  ${name}\n       ${[...new Set(problems)].slice(0, 8).join('\n       ')}`);
    }
  }),
);
if (SHEETS) {
  mkdirSync(SHEETS, { recursive: true });
  const order = Object.keys(states);
  for (const [theme, strips] of taken) {
    const place = ({ name }) => (order.indexOf(name.slice(theme.length + 1)) + 1 || order.length + 1);
    strips.sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name));
    for (let i = 0; i < strips.length; i += ON_A_SHEET)
      writeFileSync(join(SHEETS, `${theme}-${i / ON_A_SHEET + 1}.png`), Buffer.from(await lab.evaluate(paste, strips.slice(i, i + ON_A_SHEET)), 'base64'));
  }
}
await browser.close();
console.log(`${done - bad} of ${done} fine${bad ? `, pictures in ${OUT}` : ''}`);
process.exitCode = bad ? 1 : 0;
