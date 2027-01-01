/**
 * Pictures of the Control Center with invented data, and a walk through every control.
 * Needs the dev server: `npx vite --port 5320 --strictPort`.
 *
 *   node scripts/dev/controlshots.mjs <out folder> [name ...]     the named pictures, or all of them
 *   node scripts/dev/controlshots.mjs --check [name ...]          click everything, see that it really changed
 *
 * A name that ends in * stands for all that begin like it: `'size *'` is every page at every size of a large window.
 * PART=1/4 does every fourth one, so that several can run side by side.
 *
 * SKETCHES=tide,ticket puts those sketches of the playground into the picker, next to the real themes.
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.UI ?? 'http://127.0.0.1:5320';
const browsers = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const executablePath = [
  join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
  join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe'),
].find(existsSync);

const LOOK = {
  light: 'mode=light&hue=48&chroma=0.09',
  dark: 'mode=dark&hue=205&chroma=0.08',
  busy: 'mode=dark&hue=145&chroma=0.12',
  neon: 'mode=light&hue=335&chroma=0.12',
  grey: 'mode=dark&hue=none',
};
const NORMAL = { width: 920, height: 660 };
const SMALL = { width: 720, height: 520 };
/** Maximised on the usual screens at 100 to 150 %, and half a screen. */
const SIZES = { '1280': { width: 1280, height: 690 }, '1366': { width: 1366, height: 720 }, '1920': { width: 1920, height: 1032 }, '2560': { width: 2560, height: 1392 }, half: { width: 960, height: 1032 } };
const SECTIONS = ['appearance', 'dock', 'islands', 'apps', 'updates', 'about'];

/** Everything on the page about the looks, without scrolling. */
const TALL = { width: 920, height: 1260 };

const point = (i) => (page) => page.locator('[data-option]').nth(i).hover();
/** Everything that has just begun to move, held `ms` after its start. */
const hold = (page, ms) =>
  page.evaluate(async (ms) => {
    for (let i = 0; i < 40 && document.getAnimations().length < 4; i++) await new Promise((done) => setTimeout(done, 5));
    for (const animation of document.getAnimations()) (animation.pause(), (animation.currentTime = ms));
  }, ms);
const own = (page) => page.getByRole('radio', { name: 'My own' }).click();
const unfold = (page) => page.getByRole('button', { name: 'System options' }).click();
const phase = (value) => (page) =>
  page.evaluate((next) => {
    window.mock.update.phase = next;
    window.mock.sendUpdate();
  }, value);
const NOTES = '## 1.1.0\n- Window previews when you point at an app\n- The dock remembers its order on every monitor\n- Fixes a flicker after sleep';

const LONG = Array.from({ length: 4 }, (_, i) => `## Part ${i + 1}\n${Array.from({ length: 6 }, (_, k) => `- **Thing ${k + 1}** does what it did before, only better, and says so in a sentence that is long enough to need a second line\n  - And this belongs to it`).join('\n')}`).join('\n\n');

const PHASES = {
  available: { name: 'available', version: '1.1.0', notes: NOTES },
  long: { name: 'available', version: '1.10.10', notes: LONG },
  downloading: { name: 'downloading', version: '1.1.0', notes: NOTES, percent: 56 },
  ready: { name: 'ready', version: '1.1.0', notes: NOTES },
  'no notes': { name: 'ready', version: '1.1.0', notes: null },
  'up to date': { name: 'upToDate' },
  idle: { name: 'idle' },
  checking: { name: 'checking' },
  failed: { name: 'failed', message: 'GitHub did not answer. Check your internet connection and try again.' },
  'not installed': { name: 'notInstalled' },
};

/** What a page can look like besides the plain way: [section, query, act]. */
const STATES = {
  ...Object.fromEntries(SECTIONS.map((section) => [section, [section, '']])),
  own: ['appearance', '', own],
  'own ledge': ['appearance', 'theme=ledge', own],
  'no music': ['appearance', 'scenario=quiet'],
  spread: ['dock', 'arrange=spread'],
  hides: ['dock', 'autohide', (page) => page.getByRole('switch', { name: 'Hide the Windows taskbar' }).click()],
  options: ['islands', 'load', unfold],
  'options spread': ['islands', 'arrange=spread&theme=tide', unfold],
  'islands quiet': ['islands', 'scenario=quiet'],
  'pins 3': ['apps', 'apps=3'],
  'pins 40': ['apps', 'apps=53'],
  'apps off': ['apps', 'islands=music'],
  ...Object.fromEntries(Object.entries(PHASES).map(([name, value]) => [name, ['updates', '', phase(value)]])),
  reset: ['about', '', (page) => page.getByRole('button', { name: 'Reset all settings' }).click()],
};

const SHOTS = {
  ...Object.fromEntries(
    Object.entries(SIZES).flatMap(([size, box]) =>
      Object.entries(STATES).flatMap(([name, [section, query, act]]) =>
        ['light', 'dark'].map((look) => [`size ${size} ${name} ${look}`, { section, look, query: `${query}&width=${Math.max(1280, box.width)}`, act, size: box }]),
      ),
    ),
  ),
  ...Object.fromEntries(SECTIONS.flatMap((s) => ['light', 'dark'].map((l) => [`${s}-${l}`, { section: s, look: l }]))),
  ...Object.fromEntries(SECTIONS.map((s, i) => [`${s}-small`, { section: s, look: i % 2 ? 'busy' : 'light', size: SMALL }])),
  'appearance-own-light': { section: 'appearance', look: 'light', act: own },
  'appearance-own-dark': { section: 'appearance', look: 'dark', act: own },
  'appearance-neon': { section: 'appearance', look: 'neon', act: own },
  'appearance-grey': { section: 'appearance', look: 'grey' },
  'themes-tall-light': { section: 'appearance', look: 'light', size: TALL },
  'themes-tall-dark': { section: 'appearance', look: 'dark', size: TALL },
  'themes-150': { section: 'appearance', look: 'light', scale: 1.5 },
  'themes-200': { section: 'appearance', look: 'dark', scale: 2 },
  'themes-wide': { section: 'appearance', look: 'busy', size: { width: 1500, height: 1100 } },
  'themes-small-tall': { section: 'appearance', look: 'light', size: { width: 720, height: 1500 } },
  'themes-unknown': { section: 'appearance', look: 'light', query: 'theme=nonsense' },
  'themes-quiet': { section: 'appearance', look: 'dark', query: 'scenario=quiet&islands=apps', size: TALL, act: point(0) },
  'themes-nothing': { section: 'appearance', look: 'light', query: 'scenario=quiet&islands=', size: TALL, act: point(1) },
  'themes-play': { section: 'appearance', look: 'light', act: point(1) },
  'themes-stage-small': { section: 'appearance', look: 'light', size: TALL, act: (page) => page.getByRole('radio', { name: 'Small' }).click() },
  'themes-stage-large': { section: 'appearance', look: 'light', size: TALL, act: (page) => page.getByRole('radio', { name: 'Large' }).click() },
  'themes-play-still': { section: 'appearance', look: 'dark', act: point(1), still: true },
  'themes-keyboard': {
    section: 'appearance', look: 'light',
    act: async (page) => { await page.locator('[data-option] [role=radio]').first().press('ArrowRight'); },
  },
  /** The stage on its way from Islands to the next one. */
  ...Object.fromEntries(
    [0, 60, 150, 250, 400].map((ms) => [
      `themes-turn-${ms}`,
      { section: 'appearance', look: 'light', size: TALL, act: async (page) => { await page.locator('[data-option] [role=radio]').nth(1).click(); await hold(page, ms); } },
    ]),
  ),
  /** Where a colour is pulled: the stage stays. */
  'themes-sliders': {
    section: 'appearance', look: 'light',
    act: async (page) => {
      await own(page);
      const hue = page.getByRole('slider', { name: 'Hue' });
      await hue.scrollIntoViewIfNeeded();
      await drag(page, hue, 160, 0);
    },
  },
  'themes-options': { section: 'appearance', look: 'light', query: 'theme=test', test: true, size: TALL },
  /** One picture from close by, still, on the way and open: `themes-3`, `themes-3-at-80`, `themes-3-open`. Only when asked for by name. */
  ...Object.fromEntries(
    Array.from({ length: 14 }, (_, i) => i).flatMap((i) => [
      [`themes-${i}`, { section: 'appearance', look: i % 2 ? 'light' : 'dark', size: { width: 920, height: 1600 }, scale: 2, clip: i }],
      ...[40, 80, 130, 200].map((ms) => [
        `themes-${i}-at-${ms}`,
        { section: 'appearance', look: i % 2 ? 'light' : 'dark', size: { width: 920, height: 1600 }, scale: 2, clip: i, act: async (page) => { await point(i)(page); await hold(page, ms); } },
      ]),
      [`themes-${i}-open`, { section: 'appearance', look: i % 2 ? 'light' : 'dark', size: { width: 920, height: 1600 }, scale: 2, clip: i, act: point(i) }],
    ]),
  ),
  'islands-open-dark': { section: 'islands', look: 'dark', act: unfold },
  'islands-open-light': { section: 'islands', look: 'light', act: unfold },
  'islands-hover': {
    section: 'islands', look: 'busy',
    act: async (page) => { await page.getByRole('switch', { name: 'Music' }).click(); await page.locator('.ground').nth(2).hover(); },
  },
  'islands-drag': {
    section: 'islands', look: 'light',
    act: async (page) => {
      const box = await page.locator('.ground').nth(1).boundingBox();
      await page.mouse.move(box.x + 300, box.y + 50);
      await page.mouse.down();
      await page.mouse.move(box.x + 304, box.y + 90, { steps: 4 });
      await page.mouse.move(box.x + 304, box.y + 140, { steps: 4 });
    },
  },
  'islands-keyboard': { section: 'islands', look: 'dark', act: async (page) => { await page.getByRole('switch', { name: 'Music' }).press('Control+ArrowUp'); } },
  'appearance-keyboard': { section: 'appearance', look: 'light', act: async (page) => { await own(page); await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); } },
  'tabs-keyboard': { section: 'dock', look: 'light', act: (page) => page.getByRole('tab', { name: 'Dock' }).press('ArrowRight') },
  'failure': {
    section: 'dock', look: 'dark',
    act: async (page) => {
      await page.evaluate(() => (window.mock.backend.settings = () => Promise.reject('The settings could not be saved. The disk may be full.')));
      await page.getByRole('switch', { name: 'Start with Windows' }).click();
    },
  },
  'islands-quiet': { section: 'islands', look: 'dark', query: 'scenario=quiet' },
  'apps-hover': {
    section: 'apps', look: 'light',
    act: async (page) => {
      await page.evaluate(() => { window.mock.apps.items[5].missing = true; window.mock.sendIsland('apps'); });
      await page.locator('.pin').nth(1).hover();
    },
  },
  'apps-drag': {
    section: 'apps', look: 'dark',
    act: async (page) => {
      const box = await page.locator('.pin').nth(1).boundingBox();
      await page.mouse.move(box.x + 60, box.y + 60);
      await page.mouse.down();
      await page.mouse.move(box.x + 180, box.y + 70, { steps: 6 });
      await page.mouse.move(box.x + 280, box.y + 75, { steps: 6 });
    },
  },
  'apps-many': { section: 'apps', look: 'busy', query: 'scenario=many' },
  'apps-off': { section: 'apps', look: 'light', act: (page) => page.evaluate(() => window.mock.backend.settings({ type: 'setIslandEnabled', id: 'apps', enabled: false })) },
  'updates-news': { section: 'updates', look: 'light', act: phase({ name: 'available', version: '1.1.0', notes: NOTES }) },
  'updates-half': { section: 'updates', look: 'dark', act: phase({ name: 'downloading', version: '1.1.0', notes: NOTES, percent: 56 }) },
  'updates-ready': { section: 'updates', look: 'light', act: phase({ name: 'ready', version: '1.1.0', notes: NOTES }) },
  'updates-fine': { section: 'updates', look: 'dark', act: phase({ name: 'upToDate' }) },
  'updates-failed': { section: 'updates', look: 'dark', act: phase({ name: 'failed', message: 'GitHub did not answer. Check your internet connection and try again.' }) },
  'updates-loose': { section: 'updates', look: 'light', act: phase({ name: 'notInstalled' }) },
  'about-ask': { section: 'about', look: 'dark', act: (page) => page.getByRole('button', { name: 'Reset all settings' }).click() },
  'about-failed': {
    section: 'about', look: 'light',
    act: async (page) => { await page.getByRole('button', { name: /^Import/ }).click(); await page.getByRole('button', { name: 'Replace and import' }).click(); },
  },
  'appearance-sharp': { section: 'appearance', look: 'light', scale: 2, act: own },
  'islands-all': { section: 'islands', look: 'light', query: 'load', size: { width: 920, height: 1000 } },
  'islands-wide': { section: 'islands', look: 'dark', size: { width: 1500, height: 900 }, act: unfold },
};

/**
 * More themes than there are. They join at the end of the module that finds them, the way a new folder would.
 * `test` is Islands under another name, with one option of each kind.
 */
const guests = (sketches, test) => `
  for (const id of ${JSON.stringify(sketches)}) {
    const { default: entry } = await import('/playground/sketches/' + id + '/index.ts');
    if (!themes.has(entry.id)) themes.set(entry.id, entry);
  }
  if (${test}) themes.set('test', {
    id: 'test', name: 'Test', about: 'Islands again, with something to set.', order: 99,
    options: [
      { key: 'edge', label: 'Edge', note: 'What it is made of.', kind: 'choice', initial: 'card', choices: [{ value: 'card', label: 'Card' }, { value: 'cloth', label: 'Cloth' }] },
      { key: 'tight', label: 'Closer together', note: 'Leaves more room for apps.', kind: 'switch', initial: false },
    ],
    load: async () => {
      const { default: make } = await themes.get('islands').load();
      return { default: (options) => ((window.made ??= []).push(options), make(options)) };
    },
  });`;

/** The docks in the pictures come one by one when the page is there. Those out of sight never do. */
async function drawn(page) {
  const count = () => page.locator('.scene .island').count();
  for (let before = -1, now = await count(); now !== before; ) {
    await page.waitForTimeout(500);
    [before, now] = [now, await count()];
  }
}

const SKETCHES = process.env.SKETCHES?.split(',') ?? [];

async function open(browser, { section, look, query = '', size = NORMAL, scale = 1, sketches = SKETCHES, test = false, still = false }) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: scale, reducedMotion: still ? 'reduce' : 'no-preference' });
  if (sketches.length > 0 || test)
    await page.route('**/src/themes/index.ts*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()}\n${guests(sketches, test)}` });
    });
  page.setDefaultTimeout(15_000);
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => ['error', 'warning'].includes(message.type()) && problems.push(message.text()));
  await page.goto(`${BASE}/control.html?${LOOK[look]}&${query}#${section}`, { waitUntil: 'load' });
  await page.waitForSelector('[role=tab]').catch(() => problems.push('the page did not start'));
  await page.waitForTimeout(350);
  await page.evaluate(() => document.fonts.ready.then(() => null));
  if (section === 'appearance' || size.width >= 1240) await drawn(page);
  return { page, problems };
}

async function shoot(browser, name, out) {
  const shot = SHOTS[name];
  const { page, problems } = await open(browser, shot);
  try {
    if (shot.act) {
      await shot.act(page);
      await page.waitForTimeout(500);
    }
    const what = shot.clip === undefined ? page : page.locator('[data-option]').nth(shot.clip);
    await what.screenshot({ path: join(out, `${name.replaceAll(' ', '-')}.png`) });
  } catch (error) {
    problems.push(error.message.split('\n').slice(0, 3).join(' '));
  }
  await page.close();
  if (problems.length === 0) return;
  process.exitCode = 1;
  console.error(`${name}\n  ${[...new Set(problems)].slice(0, 6).join('\n  ')}`);
}

// ---- the walk through every control ----

/** Each step starts on a fresh page: `do` acts like a person, `see` reads what the other side has now. */
const settings = (page, read) => page.evaluate(`(${read})(window.mock.settings)`);
/** Intents the mock only prints. */
const heard = (page) => page.evaluate(() => window.heard);

const switches = [
  ['dock', 'Hide the Windows taskbar', (s) => s.dock.hideTaskbar],
  ['dock', 'Hide the dock when idle', (s) => s.dock.autoHide],
  ['dock', 'Start with Windows', (s) => s.dock.startWithWindows],
  ['dock', 'Keyboard shortcut to the dock', (s) => s.dock.keyboardShortcut],
  ['dock', 'Open apps with Windows + number', (s) => s.dock.numberKeys],
  ['apps', 'Also show apps pinned to the Windows taskbar', (s) => s.apps.followWindowsPins],
  ['updates', 'Check for updates automatically', (s) => s.updates.checkAutomatically],
];
const choices = [
  ['appearance', 'Dark', (s) => s.appearance.mode, 'dark'],
  ['appearance', 'Match Windows', (s) => s.appearance.mode, 'system'],
  ['appearance', 'Small', (s) => s.appearance.size, 'small'],
  ['appearance', 'Large', (s) => s.appearance.size, 'large'],
  ['appearance', 'My own', (s) => s.appearance.colour.source, 'manual'],
  ['dock', 'Spread out', (s) => s.dock.arrangement, 'spread'],
];
const order = (s) => s.islands.map((i) => i.id).join(' ');
/** The walks that count places know these four, however many islands there are by now. */
const four = (page) =>
  page.evaluate(() => {
    const { settings, backend } = window.mock;
    settings.islands = settings.islands.filter((i) => ['apps', 'music', 'battery', 'system'].includes(i.id));
    return backend.settings({ type: 'setUpdates', updates: settings.updates });
  });
const pins = (page) => page.evaluate(() => window.mock.apps.items.filter((i) => i.pinned).map((i) => i.name).join(' '));
const drag = async (page, locator, dx, dy) => {
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(120);
};

const options = (page) => page.locator('[data-option] [role=radio]');
/** The places of all that say they are worn. There must be one. */
const worn = (page) => options(page).evaluateAll((all) => all.flatMap((one, i) => (one.getAttribute('aria-checked') === 'true' ? [i] : [])).join());
const opened = (page, i) => page.locator('[data-option]').nth(i).locator('.island.open').waitFor({ state: 'attached' });

/** What is wrong with the page as it stands: on top of each other, cut off, too long to read, stretched, in the wrong order. */
const faults = (page, lines = true) =>
  page.evaluate((lines) => {
    const found = [];
    const scroll = document.querySelector('.scroll');
    const nameOf = (el) => (el.getAttribute('aria-label') ?? el.textContent.trim().replace(/\s+/g, ' ')).slice(0, 40) || el.className;
    const seen = (el) => el.checkVisibility() && !el.closest('.unseen') && el.getBoundingClientRect().width > 0;
    if (scroll.scrollLeft !== 0) found.push('scrolled sideways');
    const frame = scroll.getBoundingClientRect();
    const inside = { left: frame.left + 14, right: frame.right - 14 };
    const spots = [...scroll.querySelectorAll('button:not(.mini, .moves button), [role=slider], h2, h3, p, li > span, code, .picture, .stage > .stage, .leaf, .ground:has(.desk), .ground:has(.spot)')].filter((el) => seen(el) && !el.parentElement.closest('button, [inert]'));
    const boxes = spots.map((el) => {
      const r = el.getBoundingClientRect();
      return { el, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    });
    for (const { el, left, right } of boxes) if (left < inside.left - 0.5 || right > inside.right + 0.5) found.push(`outside: ${nameOf(el)}`);
    const related = (a, b) => a.contains(b) || b.contains(a);
    // A card on a picture, and the message on a shelf, are meant to lie there.
    const ground = (el) => el.matches('.ground') || el.closest('[data-option]') !== null || (el.matches('i, .leaf') && el.tagName === 'I');
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1)) {
        if (related(a.el, b.el) || ground(a.el) || ground(b.el)) continue;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) found.push(`on top of each other: ${nameOf(a.el)} / ${nameOf(b.el)}`);
      }
    for (const el of document.querySelectorAll('.tabs button > span, .scroll .words, .scroll b, .scroll small, .scroll p, .scroll h2, .scroll .act, .scroll .clip'))
      if (seen(el) && !el.closest('[inert]') && !el.matches('.tile .name, .hidden .name') && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') found.push(`cut off: ${nameOf(el)}`);
    if (lines && innerWidth >= 1240) {
      for (const el of scroll.querySelectorAll('p, li:not([data-sort]), small, .option .about')) {
        if (!seen(el) || el.closest('[inert]')) continue;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let top = null, count = 0, most = 0;
        for (let node = walker.nextNode(); node; node = walker.nextNode())
          for (let i = 0; i < node.length; i++) {
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const r = range.getBoundingClientRect();
            if (top === null || Math.abs(r.top - top) > 6) (top = r.top), (count = 0);
            most = Math.max(most, (count += 1));
          }
        if (most > 76) found.push(`a line of ${most} letters: ${nameOf(el)}`);
      }
      for (const el of scroll.querySelectorAll('.choice, [role=switch], .act')) {
        const most = el.matches('.choice') ? 708 : el.matches('.act') ? 360 : 420;
        if (seen(el) && el.querySelector('.seat') === null && el.offsetWidth > most + 1) found.push(`stretched to ${el.offsetWidth}: ${nameOf(el)}`);
      }
    }
    // The order of the Tab key: down one column, then the next one. Never back up within a column.
    const stops = [...scroll.querySelectorAll('button, [role=slider], [tabindex="0"]')].filter((el) => seen(el) && el.tabIndex === 0 && !el.closest('[inert]')).map((el) => ({ el, r: el.getBoundingClientRect() }));
    for (const [i, { el, r }] of stops.entries()) {
      const before = stops[i - 1];
      if (before && r.bottom <= before.r.top + 1 && r.left <= before.r.left) found.push(`the Tab key goes back up: ${nameOf(before.el)} > ${nameOf(el)}`);
    }
    return [...new Set(found)];
  }, lines);
/** Where everything is on the screen. */
const places = (page) =>
  page.evaluate(() => [...document.querySelectorAll('.tabs *, .page *')].filter((el) => el.checkVisibility()).map((el) => {
    const r = el.getBoundingClientRect();
    return `${el.tagName}.${typeof el.className === 'string' ? el.className.replace(/svelte-\w+/g, '').trim() : ''} ${[r.x, r.y, r.width, r.height].map((v) => Math.round(v)).join(' ')}`;
  }));
/** Maximises the window and says where everything was in the first picture after it, and how much was still on its way. */
const first = async (page, size) => {
  const caught = page.evaluate(() => new Promise((done) => addEventListener('resize', () => requestAnimationFrame(() => {
    // The size observers run after this, and then the picture is drawn. A message arrives after that.
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => done(document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getComputedTiming().duration > 0).map((a) => `${a.transitionProperty ?? a.animationName ?? 'a movement'} of ${a.effect.target?.className}`));
    port2.postMessage(0);
  }), { once: true })));
  await page.setViewportSize(size);
  return caught;
};
const RAMP = { from: [720, 520], to: [2560, 1392], steps: 92 };

const CHECKS = {
  ...Object.fromEntries(
    Object.entries(STATES).map(([name, [section, query, act]]) => [
      `slowly larger: ${name}`,
      [section, async (page, is) => {
        await page.setViewportSize({ width: 720, height: 520 });
        if (act) await act(page);
        const wrong = new Map();
        const look = async (width, height, lines) => {
          await page.setViewportSize({ width, height });
          await page.evaluate(() => document.querySelector('.scroll').scrollTo(0, 0));
          for (const fault of await faults(page, lines)) wrong.set(fault, [...(wrong.get(fault) ?? []), `${width} x ${height}`]);
        };
        for (let i = 0; i <= RAMP.steps; i++) await look(...[0, 1].map((k) => Math.round(RAMP.from[k] + ((RAMP.to[k] - RAMP.from[k]) * i) / RAMP.steps)), i % 8 === 0);
        // Wide and low, which the way above never is, the two edges of the step, and the sizes of real screens.
        for (const [width, height] of [[1239, 660], [1240, 660], [1240, 520], [1600, 520], [1920, 600], [2560, 700], [3440, 1392], ...Object.values(SIZES).map((s) => [s.width, s.height])]) await look(width, height);
        for (const [fault, at] of wrong) is('', `${fault} at ${at[0]}${at.length > 1 ? ` to ${at.at(-1)} (${at.length} sizes)` : ''}`);
      }, { query: `${query}&width=1920` }],
    ]),
  ),
  ...Object.fromEntries(
    Object.entries({ ...STATES }).map(([name, [section, query, act]]) => [
      `maximised at once: ${name}`,
      [section, async (page, is) => {
        if (act) await act(page);
        await page.mouse.move(1, 1);
        await page.waitForTimeout(700);
        for (const size of [SIZES['1920'], NORMAL, SIZES['1280'], SIZES['2560'], NORMAL]) {
          const moving = await first(page, size);
          const then = await places(page);
          is('', moving.join(', '), `nothing moves at ${size.width}`);
          await page.waitForTimeout(450);
          const now = await places(page);
          const moved = now.flatMap((place, i) => (place === then[i] ? [] : [`${then[i]} became ${place}`]));
          is('0 of the same', `${moved.length} of ${now.length === then.length ? 'the same' : `${then.length}, now ${now.length}`}`, `the first picture at ${size.width} is the last one (${moved.slice(0, 2).join(' | ')})`);
        }
      }, { query: `${query}&width=1920` }],
    ]),
  ),
  /** They come when the pointer does, and an island at the end of the dock must not lie under them. */
  ...Object.fromEntries(
    [['together', ''], ['spread', '&arrange=spread'], ['tide', '&arrange=spread&theme=tide'], ['quiet', '&scenario=quiet']].map(([name, query]) => [
      `the move buttons cover no island: ${name}`,
      ['islands', async (page, is) => {
        for (const size of [SIZES['1280'], SIZES['1920'], SIZES['2560']]) {
          await page.setViewportSize(size);
          await page.waitForTimeout(900);
          is('', await page.evaluate(() => [...document.querySelectorAll('[data-sort]')].flatMap((card) => {
            const row = card.querySelector('.island .row')?.getBoundingClientRect();
            const moves = card.querySelector('.moves').getBoundingClientRect();
            return row && row.right > moves.left ? [`${card.dataset.sort} by ${Math.round(row.right - moves.left)} px`] : [];
          }).join(', ')), `at ${size.width}`);
        }
      }, { query: `width=1920${query}` }],
    ]),
  ),
  /** A 1920 px screen at 150 %: the whole dock has to give up some of its apps, and the island in the list with it. */
  ...Object.fromEntries(
    ['appearance', 'dock', 'islands', 'apps'].map((section) => [
      `maximised at once at 150 %: ${section}`,
      [section, async (page, is) => {
        await page.waitForTimeout(900);
        for (const size of [{ width: 1280, height: 620 }, NORMAL]) is('', (await first(page, size)).join(', '), `nothing moves at ${size.width}`);
      }, { query: 'load&width=1280' }],
    ]),
  ),
  'maximising keeps what is open, focused and scrolled': ['islands', async (page, is) => {
    await unfold(page);
    await page.getByRole('switch', { name: 'Seconds' }).focus();
    const focus = () => page.evaluate(() => document.activeElement.textContent.trim().slice(0, 7));
    for (const size of [SIZES['1920'], NORMAL]) {
      await page.setViewportSize(size);
      is('Seconds', await focus(), `the focus at ${size.width}`);
      is(1, await page.getByRole('group', { name: 'System options' }).count(), 'the options stay open');
    }
    await page.evaluate(() => (location.hash = '#appearance'));
    await page.waitForTimeout(400);
    await page.setViewportSize(SIZES['1280']);
    await page.evaluate(() => document.querySelector('.scroll').scrollTo(0, 150));
    await page.setViewportSize(SIZES['1366']);
    is(150, await page.evaluate(() => document.querySelector('.scroll').scrollTop), 'the page stays where it was scrolled to');
    await page.evaluate(() => (location.hash = '#about'));
    await page.getByRole('button', { name: 'Reset all settings' }).click();
    await page.setViewportSize(SIZES['1920']);
    is('Cancel', await page.evaluate(() => document.activeElement.textContent), 'a question stays asked');
  }],
  'maximising in the middle of a drag': ['islands', async (page, is) => {
    await four(page);
    const box = await page.locator('.ground').nth(0).boundingBox();
    await page.mouse.move(box.x + 300, box.y + 50);
    await page.mouse.down();
    await page.mouse.move(box.x + 300, box.y + 60, { steps: 3 });
    await page.setViewportSize(SIZES['1920']);
    is(1, await page.locator('.lift.held').count(), 'the hand still holds it');
    const at = await page.locator('.ground').nth(1).boundingBox();
    await page.mouse.move(at.x + 300, at.y + at.height - 8, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    is('music apps battery system', await settings(page, order), 'and puts it where it lets go');
  }],
  'the large dock follows the list': ['islands', async (page, is) => {
    await four(page);
    const dock = () => page.locator('.whole .island').evaluateAll((all) => all.filter((one) => !one.inert && one.dataset.island !== 'update').map((one) => [one.getBoundingClientRect().x, one.dataset.island]).sort((a, b) => a[0] - b[0]).map(([, id]) => id).join(' '));
    /** Every island of the list stands right under its place on the dock. */
    const under = () => page.evaluate(() => [...document.querySelectorAll('[data-sort]')].flatMap((card) => {
      const [a, b] = [document.querySelector(`.whole .island[data-island="${card.dataset.sort}"]`), card.querySelector('.island')];
      if (!a || !b) return [];
      const [r, s] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
      return Math.abs(r.x - s.x) < 1 && Math.abs(r.width - s.width) < 1 ? [] : [`${card.dataset.sort}: ${r.x} ${r.width} / ${s.x} ${s.width}`];
    }).join());
    await page.waitForTimeout(600);
    is('apps music battery system', await dock());
    is('', await under(), 'each under its place');
    const box = await page.locator('.ground').nth(1).boundingBox();
    await page.mouse.move(box.x + 300, box.y + 50);
    await page.mouse.down();
    await page.mouse.move(box.x + 300, box.y + 160, { steps: 8 });
    await page.waitForTimeout(600);
    is('apps battery music system', await dock(), 'while the hand still holds it');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(600);
    is('apps music battery system', await dock(), 'and back with Esc');
    await page.getByRole('switch', { name: 'Music' }).click();
    await page.waitForTimeout(700);
    is('apps battery system', await dock(), 'without what is switched off');
    is('', await under(), 'each under its place');
    for (const query of ['tide', 'comb', 'ledge', 'skyline']) {
      await page.evaluate((theme) => { const { backend, settings } = window.mock; return backend.settings({ type: 'setAppearance', appearance: { ...settings.appearance, theme } }); }, query);
      await page.waitForTimeout(1300);
      is('', await under(), `${query}: each under its place`);
    }
  }, { size: SIZES['1920'], query: 'width=1920' }],
  'the large dock follows the apps': ['apps', async (page, is) => {
    await page.waitForTimeout(600);
    const names = () => page.locator('.whole .app').evaluateAll((all) => all.map((one) => [one.getBoundingClientRect().x, one.getAttribute('aria-label') ?? one.textContent]).sort((a, b) => a[0] - b[0]).map(([, name]) => name.split(',')[0].trim()).slice(0, 3).join());
    is('Shelf,Meridian,Bracket', await names());
    await page.getByRole('button', { name: 'Move Meridian left' }).press('Enter');
    await page.waitForTimeout(600);
    is('Meridian,Shelf,Bracket', await names());
  }, { size: SIZES['1920'], query: 'width=1920' }],
  'the large dock shows its settings': ['dock', async (page, is) => {
    await page.waitForTimeout(600);
    const box = async (what) => (await page.locator(`.whole ${what}`).first().boundingBox());
    const [apps, desk] = [await box('[data-island=apps]'), await box('.desk')];
    await page.getByRole('radio', { name: 'Spread out' }).click();
    await page.waitForTimeout(700);
    is(true, (await box('[data-island=apps]')).x < desk.x + 30, 'spread out: the apps stand on the left');
    await page.getByRole('switch', { name: 'Hide the dock when idle' }).click();
    await page.waitForTimeout(700);
    is(true, (await box('[data-island=apps]')).y > apps.y + 25, 'it hides');
    await page.locator('.whole .picture').hover();
    await page.waitForTimeout(700);
    is(Math.round(apps.y), Math.round((await box('[data-island=apps]')).y), 'and comes when it is called');
    await page.getByRole('switch', { name: 'Hide the Windows taskbar' }).click();
    await page.locator('.whole .picture').hover();
    await page.waitForTimeout(700);
    is(true, (await box('[data-island=apps]')).y < apps.y - 30, 'it stands on the taskbar when that is there');
  }, { size: SIZES['1920'], query: 'width=1920' }],
  'the theme grid in a large window': ['appearance', async (page, is) => {
    const focus = () => page.evaluate(() => [...document.querySelectorAll('[data-option] [role=radio]')].indexOf(document.activeElement));
    for (const [size, columns] of [['1920', 3], ['2560', 3], ['1280', 2]]) {
      await page.setViewportSize(SIZES[size]);
      await options(page).nth(0).focus();
      await page.keyboard.press('ArrowDown');
      is(columns, await focus(), `one row down at ${size}`);
      await page.keyboard.press('ArrowRight');
      is(columns + 1, await focus());
      await page.keyboard.press('ArrowUp');
      is(1, await focus());
      await page.keyboard.press('Home');
    }
    await page.setViewportSize(SIZES['1920']);
    await own(page);
    const all = await page.evaluate(() => { const s = document.querySelector('.scroll'); return s.scrollHeight - s.clientHeight; });
    is(0, all, 'everything is there without scrolling, also with an own colour');
  }],
  ...Object.fromEntries(
    switches.map(([section, name, read]) => [
      `switch: ${name}`,
      [section, async (page, is) => {
        const button = page.getByRole('switch', { name, exact: true });
        const before = await settings(page, read);
        is(String(before), await button.getAttribute('aria-checked'), 'shows the setting');
        await button.click();
        is(!before, await settings(page, read), 'changes it');
        await button.press('Space');
        is(before, await settings(page, read), 'and back, with the keyboard');
      }],
    ]),
  ),
  ...Object.fromEntries(
    choices.map(([section, name, read, value]) => [
      `choice: ${name}`,
      [section, async (page, is) => {
        await page.getByRole('radio', { name }).click();
        is(value, await settings(page, read));
        is('true', await page.getByRole('radio', { name }).getAttribute('aria-checked'));
      }],
    ]),
  ),
  'choice with arrow keys': ['appearance', async (page, is) => {
    await page.getByRole('radio', { name: 'Medium' }).press('ArrowRight');
    is('large', await settings(page, (s) => s.appearance.size));
    is('Large', await page.evaluate(() => document.activeElement.textContent.trim()), 'the focus goes along');
  }],
  'theme: a click puts it on': ['appearance', async (page, is) => {
    const theme = () => settings(page, (s) => s.appearance.theme);
    is('islands', await theme(), 'everybody starts with Islands');
    is('0', await worn(page), 'and sees it worn');
    await options(page).nth(1).click();
    const second = await page.locator('[data-option]').nth(1).getAttribute('data-option');
    is(second, await theme());
    is('1', await worn(page), 'only the new one is worn');
    await page.waitForFunction((id) => document.querySelector('.stage [data-theme]')?.dataset.theme === id, second);
    await page.evaluate(() => (window.heard.length = 0));
    await options(page).nth(1).click();
    is(0, (await heard(page)).length, 'the worn one is not put on again');
    await options(page).nth(0).click();
    is('islands', await theme(), 'and back');
  }],
  'theme: with the keyboard': ['appearance', async (page, is) => {
    const theme = () => settings(page, (s) => s.appearance.theme);
    const focus = () => page.evaluate(() => [...document.querySelectorAll('[data-option] [role=radio]')].indexOf(document.activeElement));
    const stops = () => options(page).evaluateAll((all) => all.map((one, i) => (one.tabIndex === 0 ? i : '')).join(''));
    const last = (await options(page).count()) - 1;
    is('0', await stops(), 'one stop for the Tab key');
    await options(page).nth(0).press('ArrowRight');
    is(1, await focus(), 'an arrow key moves on');
    is('1', await stops(), 'and the stop goes along');
    is('islands', await theme(), 'but puts nothing on');
    await opened(page, 1);
    await page.keyboard.press('Enter');
    is(await page.locator('[data-option]').nth(1).getAttribute('data-option'), await theme(), 'Enter puts it on');
    await page.keyboard.press('End');
    is(last, await focus());
    await page.keyboard.press('Space');
    is(String(last), await worn(page), 'so does Space');
    await page.keyboard.press('ArrowRight');
    is(0, await focus(), 'around the corner');
    await page.keyboard.press('ArrowDown');
    is(3, await focus(), 'one row down, with three in a row');
    await page.keyboard.press('ArrowUp');
    is(0, await focus());
    await page.keyboard.press('Tab');
    is(-1, await focus(), 'Tab leaves');
    is(String(last), await stops(), 'and comes back to the worn one');
  }],
  'theme: opens under the pointer and folds back': ['appearance', async (page, is) => {
    is(0, await page.locator('[data-option] .island.open').count(), 'all are closed');
    const running = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
    is(0, await running(), 'and still');
    for (let i = 0; i < 3; i++) {
      await point(i)(page);
      await opened(page, i);
    }
    await page.waitForTimeout(1500);
    is(1, await page.locator('[data-option] .island.open').count(), 'one at a time, for as long as it is pointed at');
    await page.mouse.move(2, 2);
    await page.waitForFunction(() => !document.querySelector('[data-option] .island.open'));
    await page.waitForTimeout(1500);
    is(0, await running(), 'still again');
    is('islands', await settings(page, (s) => s.appearance.theme), 'looking changes nothing');
  }],
  'theme: every one has a picture, a name and a line': ['appearance', async (page, is) => {
    await page.setViewportSize(TALL);
    await drawn(page);
    for (const option of await page.locator('[data-option]').all()) {
      const id = await option.getAttribute('data-option');
      is(id, await option.locator('[data-theme]').getAttribute('data-theme'), `${id} is drawn in its own theme`);
      is(2, await option.locator('.island').count(), `${id}: the apps and one widget`);
      const said = await option.locator('[role=radio]').evaluate((one) => ['aria-labelledby', 'aria-describedby'].map((a) => document.getElementById(one.getAttribute(a))?.textContent.trim().length > 2).join());
      is('true,true', said, `${id} has a name and a description`);
    }
  }],
  'theme: a name nobody knows': ['appearance', async (page, is) => {
    is('0', await worn(page), 'Islands is worn');
    is('islands', await page.locator('.stage [data-theme]').getAttribute('data-theme'), 'and stands on the stage');
    await options(page).nth(0).click();
    is('islands', await settings(page, (s) => s.appearance.theme), 'a click makes it real');
  }, { query: 'theme=nonsense' }],
  'theme: its own options': ['appearance', async (page, is) => {
    const saved = () => settings(page, (s) => JSON.stringify(s.appearance.themeOptions));
    await page.evaluate(() => {
      const { backend, settings } = window.mock;
      return backend.settings({ type: 'setAppearance', appearance: { ...settings.appearance, themeOptions: { tide: { some: 'thing' } } } });
    });
    await page.getByRole('radio', { name: 'Cloth' }).click();
    is('{"tide":{"some":"thing"},"test":{"edge":"cloth"}}', await saved(), 'those of other themes stay');
    await page.getByRole('switch', { name: 'Closer together' }).click();
    is('{"tide":{"some":"thing"},"test":{"edge":"cloth","tight":true}}', await saved());
    await page.waitForFunction(() => { const last = window.made.at(-1); return last.edge === 'cloth' && last.tight === true; });
    await options(page).nth(0).click();
    is(0, await page.getByRole('radio', { name: 'Cloth' }).count(), 'gone with the theme');
    is('{"tide":{"some":"thing"},"test":{"edge":"cloth","tight":true}}', await saved(), 'but kept');
  }, { query: 'theme=test', test: true }],
  'own colour': ['appearance', async (page, is) => {
    const colour = () => settings(page, (s) => s.appearance.colour);
    await own(page);
    is(48, (await colour()).hue, 'starts as the wallpaper');
    await page.getByRole('radio', { name: 'Moss' }).click();
    is(135, (await colour()).hue, 'a preset');
    const hue = page.getByRole('slider', { name: 'Hue' });
    await hue.press('ArrowRight');
    is(140, (await colour()).hue, 'an arrow key is 5 degrees');
    await drag(page, hue, 200, 0);
    is(true, (await colour()).hue > 250, 'pulled');
    await page.getByRole('slider', { name: 'Strength' }).press('End');
    is(0.2, (await colour()).chroma, 'never above 0.2');
    const accent = await page.evaluate(() => document.documentElement.style.getPropertyValue('--accent'));
    await page.getByRole('radio', { name: 'From the wallpaper' }).click();
    is('wallpaper', (await colour()).source);
    await page.waitForTimeout(50);
    is(false, accent === (await page.evaluate(() => document.documentElement.style.getPropertyValue('--accent'))), 'the window wears it');
    await own(page);
    is(0.2, (await colour()).chroma, 'the own colour is kept');
  }],
  'follows Windows live': ['appearance', async (page, is) => {
    await page.getByRole('radio', { name: 'Match Windows' }).click();
    const mode = () => page.evaluate(() => document.documentElement.dataset.mode);
    is('dark', await mode());
    await page.evaluate(() => { window.mock.theme.windowsDark = false; window.mock.sendTheme(); });
    is('light', await mode());
  }],
  'every island turns on and off': ['islands', async (page, is) => {
    const cards = page.locator('[data-sort]');
    is(await settings(page, order), (await cards.evaluateAll((all) => all.map((card) => card.dataset.sort))).join(' '), 'all are there, in order');
    for (const card of await cards.all()) {
      const id = await card.getAttribute('data-sort');
      const button = card.getByRole('switch').first();
      const on = () => page.evaluate((which) => window.mock.settings.islands.find((i) => i.id === which).enabled, id);
      const before = await on();
      is(String(before), await button.getAttribute('aria-checked'), `${id} shows the setting`);
      await button.click();
      is(!before, await on(), `${id} changes`);
      await button.press('Space');
      is(before, await on(), `${id} goes back with the keyboard`);
    }
  }],
  'island order': ['islands', async (page, is) => {
    await four(page);
    await drag(page, page.locator('.ground').nth(0), 0, 125);
    is('music apps battery system', await settings(page, order), 'dragged');
    await page.getByRole('switch', { name: 'System' }).press('Control+ArrowUp');
    is('music apps system battery', await settings(page, order), 'with the keyboard');
    is('System', await page.evaluate(() => document.activeElement.textContent.includes('System') && 'System'), 'the focus stays');
    await page.locator('.ground').nth(3).hover();
    await page.getByRole('button', { name: 'Move Bluetooth batteries up' }).click();
    is('music apps battery system', await settings(page, order), 'with a button');
  }],
  'drag and Esc': ['islands', async (page, is) => {
    await four(page);
    const box = await page.locator('.ground').nth(0).boundingBox();
    await page.mouse.move(box.x + 300, box.y + 50);
    await page.mouse.down();
    await page.mouse.move(box.x + 300, box.y + 190, { steps: 6 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    is('apps music battery system', await settings(page, order));
    is('Apps', await page.locator('[data-sort] b').first().textContent(), 'and it lies where it was');
  }],
  'island options': ['islands', async (page, is) => {
    await four(page);
    await unfold(page);
    const options = () => settings(page, (s) => s.islands[3].options);
    await page.getByRole('radio', { name: '12 hours' }).click();
    await page.getByRole('switch', { name: 'Seconds' }).click();
    await page.getByRole('switch', { name: 'Date next to the time' }).click();
    await page.getByRole('switch', { name: 'Button for hidden icons' }).click();
    is(JSON.stringify({ clock: '12h', showSeconds: true, showDate: false, showTray: false }), JSON.stringify(await options()));
    is(1, await page.locator('.ground .hours small').count(), 'the island above shows it');
  }],
  'unknown islands and values': ['islands', async (page, is) => {
    await four(page);
    await page.evaluate(() => {
      window.mock.settings.islands.splice(1, 0, { id: 'weather', enabled: true, options: {} });
      window.mock.settings.islands.at(-1).options = { clock: 'sundial', showSeconds: 'often' };
      window.mock.backend.settings({ type: 'setUpdates', updates: { checkAutomatically: true } });
    });
    is(4, await page.locator('[data-sort]').count());
    await unfold(page);
    is('true', await page.getByRole('radio', { name: 'Match Windows' }).getAttribute('aria-checked'));
    await page.getByRole('switch', { name: 'Apps' }).press('Control+ArrowDown');
    is('music weather apps battery system', await settings(page, order), 'the unknown one keeps its place');
  }],
  'app order': ['apps', async (page, is) => {
    await drag(page, page.locator('.pin').nth(0), 285, 0);
    is('Meridian Bracket Shelf Murmur Post Groove Arcade', await pins(page), 'dragged');
    await page.getByRole('button', { name: 'Move Shelf left' }).press('Enter');
    await page.waitForTimeout(80);
    is('Meridian Shelf Bracket Murmur Post Groove Arcade', await pins(page), 'with a button');
    await page.getByRole('button', { name: 'Unpin Shelf' }).press('Control+ArrowRight');
    await page.waitForTimeout(80);
    is('Meridian Bracket Shelf Murmur Post Groove Arcade', await pins(page), 'with the keyboard');
  }],
  'pin and unpin': ['apps', async (page, is) => {
    await page.locator('.pin').nth(1).hover();
    await page.getByRole('button', { name: 'Unpin Meridian' }).click();
    await page.waitForTimeout(80);
    is('Shelf Bracket Murmur Post Groove Arcade', await pins(page));
    await page.getByRole('button', { name: 'Pin an app' }).click();
    await page.getByRole('button', { name: 'Show Facet again' }).click();
    is('apps {"type":"pinFile"} | apps {"type":"pin","key":"hidden-1"}', (await heard(page)).filter((t) => t.includes('"pin')).join(' | '));
  }],
  'apps island off': ['apps', async (page, is) => {
    await page.evaluate(() => window.mock.backend.settings({ type: 'setIslandEnabled', id: 'apps', enabled: false }));
    await page.getByRole('button', { name: 'Turn it on' }).click();
    is(true, await settings(page, (s) => s.islands[0].enabled));
    is(7, await page.locator('.pin').count());
  }],
  'an update from start to end': ['updates', async (page, is) => {
    const step = (text) => page.getByRole('heading', { name: text }).waitFor();
    await page.getByRole('button', { name: 'Check now' }).click();
    await step('Looking for updates');
    await step('A new version is here');
    await page.getByText('Last checked just now').waitFor();
    await page.getByRole('button', { name: 'Download' }).click();
    await step('Downloading the new version');
    await step('Ready to install');
    is(false, (await heard(page)).includes('update restartAndInstall'), 'nothing installs by itself');
    await page.getByRole('button', { name: 'Restart and install' }).click();
    is(true, (await heard(page)).includes('update restartAndInstall'));
  }],
  'about': ['about', async (page, is) => {
    await page.getByRole('button', { name: 'Open settings folder' }).click();
    await page.getByRole('button', { name: 'Open log folder' }).click();
    await page.getByRole('button', { name: 'Quit SuperBar' }).click();
    is('settings {"type":"openDataFolder"} | settings {"type":"openLogFolder"} | dock {"type":"quit"}', (await heard(page)).join(' | '));
    await page.getByRole('button', { name: /^Import/ }).click();
    is('Cancel', await page.evaluate(() => document.activeElement.textContent), 'the safe answer has the focus');
    await page.getByRole('button', { name: 'Replace and import' }).click();
    await page.getByText('There are no settings from SuperBar 0.1 on this PC.').waitFor();
  }],
  'reset asks first': ['about', async (page, is) => {
    await page.evaluate(() => window.mock.backend.settings({ type: 'setUpdates', updates: { checkAutomatically: false } }));
    const state = () => settings(page, (s) => s.updates.checkAutomatically);
    await page.getByRole('button', { name: 'Reset all settings' }).click();
    await page.keyboard.press('Escape');
    is(false, await state(), 'Esc is a no');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    is(true, await state());
  }],
  'peek at the taskbar': ['dock', async (page, is) => {
    await page.getByRole('button', { name: 'Show it for a moment' }).click();
    is('dock {"type":"peekTaskbar"}', (await heard(page)).join());
  }],
  'tabs': ['dock', async (page, is) => {
    const at = () => page.evaluate(() => `${[...document.querySelectorAll('h1')].filter((h) => h.checkVisibility()).map((h) => h.textContent)} ${location.hash}`);
    is('Dock #dock', await at(), 'opened by Rust');
    await page.getByRole('tab', { name: 'Dock' }).press('ArrowRight');
    is('Islands #islands', await at());
    // In one go, because the moment is short.
    is('About', await page.evaluate(async () => {
      document.querySelector('#tab-about').click();
      await new Promise(requestAnimationFrame);
      return [...document.querySelectorAll('.page')].filter((p) => p.checkVisibility()).map((p) => p.querySelector('h1').textContent).join();
    }), 'the old page is gone at once');
    await page.getByRole('tab', { name: 'About' }).focus();
    await page.keyboard.press('ArrowRight');
    is('Appearance #appearance', await at(), 'around the corner');
    await page.evaluate(() => (location.hash = '#updates'));
    await page.waitForTimeout(60);
    is('Updates #updates', await at(), 'Rust asks for another section');
    await page.getByRole('tab', { name: 'About' }).click();
    await page.evaluate(() => (location.hash = '#updates'));
    await page.waitForTimeout(60);
    is('Updates #updates', await at(), 'and for the same one again');
  }],
  'a failure is said': ['dock', async (page, is) => {
    await page.evaluate(() => (window.mock.backend.settings = () => Promise.reject('The settings could not be saved.')));
    await page.getByRole('switch', { name: 'Start with Windows' }).click();
    await page.getByText('The settings could not be saved.').waitFor();
    await page.getByRole('button', { name: 'Close this message' }).click();
    is(0, await page.getByText('The settings could not be saved.').count());
  }],
  ...Object.fromEntries([['', SMALL], [' at 1280', SIZES['1280']], [' at 1920', SIZES['1920']]].map(([where, size]) => [`nothing runs at rest, nothing scrolls sideways, nothing is too small${where}`, ['appearance', async (page, is) => {
    await page.setViewportSize(size);
    await own(page);
    for (const section of SECTIONS) {
      await page.evaluate((id) => (location.hash = `#${id}`), section);
      if (section === 'islands') await unfold(page);
      await page.waitForTimeout(650);
      const found = await page.evaluate(() => ({
        running: document.getAnimations().filter((a) => a.playState === 'running').length,
        sideways: [...document.querySelectorAll('.scroll, .scroll *')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'auto').length,
        small: [...document.querySelectorAll('button, [role=slider]')]
          .filter((el) => !el.closest('[inert]') && (el.offsetWidth < 32 || el.offsetHeight < 32))
          .map((el) => el.getAttribute('aria-label') ?? el.textContent),
        text: [...document.querySelectorAll('.scroll *, .tabs *')]
          .filter((el) => !el.closest('[inert], [aria-hidden]') && [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()))
          .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 13).map((el) => el.textContent),
        nameless: [...document.querySelectorAll('button')].filter((el) => !el.closest('[inert]') && !el.textContent.trim() && !el.getAttribute('aria-label')).length,
      }));
      is(JSON.stringify({ running: 0, sideways: 0, small: [], text: [], nameless: 0 }), JSON.stringify(found), section);
    }
  }]])),
};

async function check(browser, name) {
  const [section, walk, more] = CHECKS[name];
  const { page, problems } = await open(browser, { section, look: 'light', ...more });
  await page.evaluate(() => {
    const { backend } = window.mock;
    window.heard = [];
    const note = (what, value) => window.heard.push(`${what} ${typeof value === 'string' ? value : JSON.stringify(value)}`);
    for (const what of ['dock', 'settings', 'update']) {
      const real = backend[what];
      backend[what] = (intent) => (note(what, intent), real(intent));
    }
    const island = backend.island;
    backend.island = (id, intent) => (note(id, intent), island(id, intent));
  });
  const is = (wanted, got, what = '') => wanted === got || problems.push(`${what || 'wrong'}: wanted ${wanted}, got ${got}`);
  try {
    await walk(page, is);
  } catch (error) {
    problems.push(error.message.split('\n').slice(0, 3).join(' '));
  }
  await page.close();
  if (problems.length > 0) process.exitCode = 1;
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name}${problems.map((p) => `\n       ${p}`).join('')}`);
}

const [out, ...names] = process.argv.slice(2);
const checking = out === '--check';
if (!out) throw new Error('Say where the pictures go, or --check.');
if (!checking) mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath });
const known = Object.keys(checking ? CHECKS : SHOTS);
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number);
const queue = (names.length ? names.flatMap((name) => (name.endsWith('*') ? known.filter((one) => one.startsWith(name.slice(0, -1))) : [name])) : known.filter((name) => !/^themes-(turn-)?\d+(-.*)?$/.test(name))).filter(
  (_, i) => i % parts === part - 1,
);
await Promise.all(
  Array.from({ length: Number(process.env.AT_ONCE ?? 6) }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) await (checking ? check(browser, name) : shoot(browser, name, out));
  }),
);
await browser.close();
