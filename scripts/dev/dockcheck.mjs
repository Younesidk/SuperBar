/**
 * Uses the dock the way a hand does, in a headless browser with invented data. Needs the dev server on port 5320.
 *   node scripts/dev/dockcheck.mjs [part of a check's name]      THEME=tide wears another theme
 */
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.UI ?? 'http://127.0.0.1:5320';
const THEME = process.env.THEME ?? 'islands';
const browsers = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const executablePath = [
  join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
  join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe'),
].find(existsSync);

const SETTLE = 700;
const box = (page, selector) => page.locator(selector).first().boundingBox();
const island = (page, id) => box(page, `[data-island="${id}"] > .row`);
const orderOf = (page) =>
  page.evaluate(() => [...document.querySelectorAll('[data-island]')].sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x).map((e) => e.dataset.island));
const saved = (page) => page.evaluate(() => window.mock.settings.islands.filter((i) => i.enabled).map((i) => i.id));
const told = (page, type) => page.evaluate((t) => window.mock.told[t], type);
const openCard = (page) => page.locator('[role=dialog]:not([inert])').count();
const middle = ({ x, y, width, height }) => [x + width / 2, y + height / 2];
async function clickIsland(page, id) {
  const { x, y, width, height } = await island(page, id);
  await page.mouse.click(x + width - 5, y + height / 2);
}
async function drag(page, from, dx, { release = true, steps = 12 } = {}) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(from[0] + dx, from[1], { steps });
  if (release) await page.mouse.up();
}

const checks = {
  async 'an island opens in place and Esc folds it back'(page) {
    const before = await island(page, 'system');
    await clickIsland(page, 'system');
    await page.waitForTimeout(SETTLE);
    assert.equal(await openCard(page), 1);
    assert.equal((await told(page, 'setOpen')).open, true);
    const card = await box(page, '[role=dialog]:not([inert])');
    assert.ok(Math.abs(card.y + card.height - (before.y + before.height)) < 1, 'same baseline');
    assert.ok(card.height > 200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(SETTLE);
    assert.equal(await openCard(page), 0);
    assert.equal((await told(page, 'setOpen')).open, false);
  },
  async 'a click elsewhere closes, a click on another island opens that one'(page) {
    await clickIsland(page, 'music');
    await page.waitForTimeout(SETTLE);
    await clickIsland(page, 'battery');
    await page.waitForTimeout(SETTLE);
    assert.match(await page.locator('[role=dialog]:not([inert])').getAttribute('aria-label'), /batteries/);
    await page.mouse.click(400, 200);
    await page.waitForTimeout(SETTLE);
    assert.equal(await openCard(page), 0);
  },
  async 'pointing at a running app shows its windows, and they can be reached'(page) {
    const app = await box(page, '[data-part=app][data-windows]');
    await page.mouse.move(...middle(app));
    await page.waitForTimeout(SETTLE + 200);
    const asked = await page.evaluate(() => window.mock.previews);
    assert.ok(asked.length >= 2, 'one picture per window');
    const frames = await page.locator('.names .frame').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON()));
    asked.forEach((p, i) => assert.ok(Math.abs(p.x - frames[i].x) <= 1 && Math.abs(p.y - frames[i].y) <= 1, `where the page left room: ${JSON.stringify([p, frames[i]])}`));
    const region = await told(page, 'setRegion');
    // The region counts from the top of the dock's window, which ends where this page ends.
    const above = 1080 - (await page.evaluate(() => window.mock.dock.height));
    const inside = ([x, y]) => region.rects.some((r) => x >= r.x && x < r.x + r.width && y - above >= r.y && y - above < r.y + r.height);
    frames.forEach((f) => assert.ok(inside(middle(f)), 'the window exists there'));
    // Slowly over to the last picture: it must not leave on the way.
    await page.mouse.move(...middle(frames.at(-1)), { steps: 20 });
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.names .frame').count(), frames.length);
    await page.mouse.click(...middle(frames.at(-1)));
    await page.waitForTimeout(SETTLE);
    assert.equal(await page.locator('.names .frame').count(), 0);
    assert.deepEqual(await page.evaluate(() => window.mock.previews), []);
    assert.equal(await page.evaluate((id) => window.mock.apps.items.flatMap((i) => i.windows).find((w) => w.active)?.id === id, asked.at(-1).window), true);
  },
  async 'the pictures follow when the dock moves over'(page) {
    await page.mouse.move(...middle(await box(page, '[data-part=app][data-windows]')));
    await page.waitForTimeout(SETTLE + 200);
    // A neighbour gets wider.
    await page.evaluate(() => { window.mock.music.sessions[0].title = 'Tide'; window.mock.sendIsland('music'); });
    await page.waitForTimeout(SETTLE);
    const moved = await page.locator('.names .frame').first().boundingBox();
    assert.ok(Math.abs((await page.evaluate(() => window.mock.previews))[0].x - moved.x) <= 1, 'they follow the dock');
  },
  async 'the pictures are gone before anything moves'(page) {
    await page.mouse.move(...middle(await box(page, '[data-part=app][data-windows]')));
    await page.waitForTimeout(SETTLE + 200);
    await page.mouse.click(...middle(await box(page, '[data-part=app][data-windows]')), { button: 'right' });
    await page.waitForTimeout(60);
    assert.deepEqual(await page.evaluate(() => window.mock.previews), []);
    await page.waitForTimeout(SETTLE);
    assert.ok((await page.evaluate(() => window.mock.previews)).length >= 2, 'now they are in the card');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(40);
    assert.deepEqual(await page.evaluate(() => window.mock.previews), []);
  },
  async 'ten quick clicks leave a sane dock'(page) {
    const at = await island(page, 'battery');
    for (let i = 0; i < 10; i++) {
      await page.mouse.click(at.x + at.width / 2, at.y + 45);
      await page.waitForTimeout(45);
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(SETTLE);
    assert.equal(await openCard(page), 0);
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  },
  async 'an island can be dragged past another, and the order is saved'(page) {
    const music = await island(page, 'music');
    const battery = await island(page, 'battery');
    await drag(page, [music.x + 100, music.y + 28], battery.width + 14);
    await page.waitForTimeout(SETTLE);
    assert.deepEqual(await saved(page), ['apps', 'battery', 'music', 'system']);
    assert.deepEqual((await orderOf(page)).slice(0, 4), ['apps', 'battery', 'music', 'system']);
    assert.equal(await openCard(page), 0, 'letting go is not a click');
  },
  async 'Esc puts a dragged island back'(page) {
    const music = await island(page, 'music');
    await drag(page, [music.x + 100, music.y + 28], 400, { release: false });
    await page.waitForTimeout(100);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(SETTLE);
    assert.deepEqual(await saved(page), ['apps', 'music', 'battery', 'system']);
    assert.ok(Math.abs((await island(page, 'music')).x - music.x) < 1);
  },
  async 'an app can be dragged, and only the app'(page) {
    const first = await page.locator('[data-part=app]').first().getAttribute('aria-label');
    await drag(page, middle(await box(page, '[data-part=app]')), 120);
    await page.waitForTimeout(SETTLE);
    const keys = await page.evaluate(() => window.mock.apps.items.map((i) => i.key));
    assert.equal(keys.indexOf('app-0'), 2, `the first app is third now: ${keys.slice(0, 4)}`);
    assert.deepEqual(await saved(page), ['apps', 'music', 'battery', 'system']);
    assert.ok(first);
    assert.equal(await page.evaluate(() => window.mock.apps.items[2].windows.some((w) => w.active)), false, 'letting go is not a click');
  },
  async 'news about an app does not end a drag, and the next click counts'(page) {
    await drag(page, middle(await box(page, '[data-part=app]')), 120, { release: false });
    // A window changes its title.
    await page.evaluate(() => window.mock.sendIsland('apps', structuredClone(window.mock.apps)));
    await page.waitForTimeout(50);
    await page.mouse.up();
    await page.waitForTimeout(SETTLE);
    const order = () => page.evaluate(() => window.mock.apps.items.map((i) => i.key));
    assert.equal((await order()).indexOf('app-0'), 2);
    const closed = page.locator('[data-part=app][data-pose=closed]').first();
    await closed.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    assert.ok(await page.evaluate(() => window.mock.apps.items.some((i) => i.windows.some((w) => w.active))));
  },
  async 'letting go over the desktop leaves nothing in the hand'(page) {
    for (const [selector, orderNow] of [['[data-part=app]', () => page.evaluate(() => window.mock.apps.items.map((i) => i.key).join())], ['[data-island="system"] > .row', async () => (await saved(page)).join()]]) {
      const from = middle(await box(page, selector));
      const before = await orderNow();
      await page.mouse.move(...from);
      // Straight up and out of the dock, where the release goes to another window.
      await page.evaluate(([sel, x, y]) => {
        const el = document.elementFromPoint(x, y);
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1 }));
      }, [selector, ...from]);
      await page.mouse.move(from[0] - 150, from[1], { steps: 8 });
      await page.waitForTimeout(SETTLE);
      assert.equal(await page.locator('.dragging, .held').count(), 0);
      assert.equal(await orderNow(), before);
    }
  },
  async 'the focus goes back to the app whose card it was'(page) {
    const app = page.locator('[data-part=app]').nth(1);
    await app.focus();
    await page.keyboard.press('Shift+F10');
    await page.waitForTimeout(SETTLE);
    assert.equal(await openCard(page), 1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(SETTLE);
    assert.equal(await app.evaluate((el) => el === document.activeElement), true);
  },
  async 'an app starts, comes to the front and folds away'(page) {
    const closed = page.locator('[data-part=app][data-pose=closed]').first();
    const name = (await closed.getAttribute('aria-label')).split(',')[0];
    const pose = () => page.evaluate((n) => { const i = window.mock.apps.items.find((x) => x.name === n); return i.windows.map((w) => (w.active ? 'front' : w.minimised ? 'away' : 'back')).join(); }, name);
    await closed.click();
    await page.waitForTimeout(150);
    assert.equal(await pose(), 'front');
    await page.locator(`[data-part=app][aria-label^="${name}"]`).click();
    await page.waitForTimeout(150);
    assert.equal(await pose(), 'away');
    await page.locator(`[data-part=app][aria-label^="${name}"]`).click({ button: 'middle' });
    await page.waitForTimeout(150);
    assert.equal(await pose(), 'away,front');
  },
  async 'a right click shows windows and actions above a row that still works'(page) {
    await page.locator('[data-part=app][data-pose=running]').nth(1).click({ button: 'right' });
    await page.waitForTimeout(SETTLE);
    assert.equal(await page.locator('[role=dialog] li').count(), 3);
    await page.locator('[role=dialog] .shut').first().click();
    await page.waitForTimeout(SETTLE);
    assert.equal(await page.locator('[role=dialog] li').count(), 2);
    await page.locator('[data-part=app][data-pose=focused]').click({ button: 'right' });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[role=dialog] h2').textContent(), 'Bracket');
    await page.locator('[role=menuitem]', { hasText: 'Unpin' }).click();
    await page.waitForTimeout(SETTLE);
    assert.equal(await openCard(page), 0);
    assert.equal(await page.evaluate(() => window.mock.apps.items.find((i) => i.name === 'Bracket').pinned), false);
  },
  async 'the keyboard reaches everything'(page) {
    await page.evaluate(() => window.mock.signal('keyboardFocus'));
    await page.waitForTimeout(50);
    const label = () => page.evaluate(() => document.activeElement.getAttribute('aria-label'));
    assert.equal(await label(), 'Start');
    await page.keyboard.press('ArrowRight');
    assert.match(await label(), /^Shelf/);
    await page.keyboard.press('Control+ArrowRight');
    await page.waitForTimeout(300);
    assert.match(await label(), /^Shelf/, 'the focus goes along');
    assert.equal(await page.evaluate(() => window.mock.apps.items[1].key), 'app-0');
    await page.keyboard.press('Shift+F10');
    await page.waitForTimeout(SETTLE);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('role')), 'menuitem');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(SETTLE);
    for (let i = 0; i < 30 && !/batteries/.test(await label()); i++) await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(SETTLE);
    assert.equal(await openCard(page), 1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(SETTLE);
    assert.match(await label(), /batteries/, 'the focus returns');
    await page.keyboard.press('Escape');
    assert.equal((await told(page, 'setTyping')).typing, false);
  },
  async 'the window is only as large as what is on it'(page) {
    await page.waitForTimeout(SETTLE * 2);
    const high = ({ rects }) => Math.max(...rects.map((r) => r.y + r.height)) - Math.min(...rects.map((r) => r.y));
    const area = (region) => region.rects.reduce((sum, r) => sum + r.width * r.height, 0);
    const rest = await told(page, 'setRegion');
    if (THEME === 'islands') assert.equal(rest.rects.length, 5);
    assert.ok(high(rest) < (THEME === 'islands' ? 90 : 125), `${high(rest)} high at rest`);
    await clickIsland(page, 'system');
    await page.waitForTimeout(30);
    const opening = await told(page, 'setRegion');
    assert.ok(area(opening) > area(rest) * (THEME === 'islands' ? 2 : 1.25), `room is there before the movement: ${area(rest)}, ${area(opening)}`);
    await page.waitForTimeout(SETTLE);
    const card = await box(page, '[role=dialog]:not([inert])');
    const { rects } = await told(page, 'setRegion');
    // Not its corners, which a theme may cut off. The window is 680 high and stands on the lower edge of this page.
    for (const [px, py] of [[0.5, 0.02], [0.5, 0.5], [0.5, 0.98], [0.02, 0.5], [0.98, 0.5]]) {
      const [cx, cy] = [card.x + card.width * px, card.y + card.height * py - 400];
      assert.ok(rects.some((r) => cx >= r.x && cx < r.x + r.width && cy >= r.y && cy < r.y + r.height), `the open card is inside at ${px}, ${py}`);
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(SETTLE);
    const again = await told(page, 'setRegion');
    if (THEME === 'islands') assert.deepEqual(again, rest);
    else assert.ok(Math.abs(area(again) - area(rest)) < area(rest) * 0.003, `as small as before: ${area(rest)}, ${area(again)}`);
  },
  async 'hiding leaves a line at the edge that brings the dock back'(page) {
    await page.mouse.move(960, 1050);
    await page.waitForTimeout(100);
    await page.mouse.move(960, 300);
    await page.evaluate(() => { window.mock.settings.dock.autoHide = true; window.mock.backend.settings({ type: 'setUpdates', updates: window.mock.settings.updates }); });
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerleave')));
    await page.waitForTimeout(2200);
    const region = await told(page, 'setRegion');
    assert.equal(region.rects.length, 1);
    assert.equal(region.rects[0].height, 2);
    assert.equal((await told(page, 'reserve')).height, 0);
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerenter')));
    await page.waitForTimeout(300);
    assert.ok((await told(page, 'setRegion')).rects.length > 1);
    // Wherever the mouse waits at the edge, the dock it has called stays, also below something that floats.
    await page.waitForTimeout(1500);
    const { rects } = await told(page, 'setRegion');
    const [line] = region.rects;
    const low = rects.filter((r) => r.y + r.height >= line.y + 2).sort((a, b) => a.x - b.x);
    let to = line.x;
    for (const r of low) if (r.x <= to) to = Math.max(to, r.x + r.width);
    assert.ok(to >= line.x + line.width - 1, `an opening at ${to}`);
  },
  async 'the wheel over the system island changes the volume, once per notch'(page) {
    const at = await island(page, 'system');
    await page.mouse.move(at.x + 100, at.y + 28);
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.mock.system.volume.level), 64);
    assert.equal(await page.locator('[data-island="system"] .figure').first().textContent(), '64');
  },
  async 'islands leave when they have nothing to say, and come back'(page) {
    await page.evaluate(() => { window.mock.music.sessions = []; window.mock.sendIsland('music'); });
    await page.waitForTimeout(SETTLE);
    assert.equal(await page.locator('[data-island="music"]').count(), 0);
    if (THEME === 'islands') assert.equal((await told(page, 'setRegion')).rects.length, 4);
  },
  async 'on a small screen the time stays in sight beside every card'(page) {
    for (const width of [1366, 1536]) {
      await page.setViewportSize({ width, height: 720 });
      await page.goto(`${BASE}/index.html?theme=${THEME}&mode=dark&width=${width}`);
      await page.waitForSelector('main .island .row');
      await page.waitForTimeout(500);
      const fits = async (what) => {
        await page.waitForTimeout(SETTLE);
        assert.equal(await openCard(page), 1, `${what} is open`);
        for (const part of ['[role=dialog]:not([inert])', '[data-island="system"] .row']) {
          const { x, width: w } = await box(page, part);
          assert.ok(x >= 0 && x + w <= width, `${what} at ${width}: ${part} from ${Math.round(x)} to ${Math.round(x + w)}`);
        }
        await page.keyboard.press('Escape');
        await page.waitForTimeout(SETTLE);
      };
      for (const id of await orderOf(page)) {
        if (id === 'apps') continue;
        await clickIsland(page, id);
        await fits(id);
      }
      for (const app of ['[data-part=app][data-pose=focused]', '[data-part=app][data-windows]', '[data-part=app][data-pose=closed]']) {
        if (!(await page.locator(app).count())) continue;
        await page.locator(app).first().click({ button: 'right' });
        await fits(app);
      }
    }
  },
  async 'a second app right after the first gets the card, whole and at rest'(page) {
    const press = async (nth) => page.mouse.click(...middle(await page.locator('[data-part=app]').nth(nth).boundingBox()), { button: 'right' });
    for (const [first, second, pause] of [[5, 1, 90], [1, 5, 90], [2, 4, 260]]) {
      await press(first);
      await page.waitForTimeout(pause);
      await press(second);
      await page.waitForTimeout(SETTLE + 300);
      assert.equal(await openCard(page), 1);
      const [card, name, rects] = await page.evaluate((nth) => {
        const card = document.querySelector('[role=dialog]:not([inert])');
        const parts = [...card.querySelectorAll('[data-fade], [data-morph]')].filter((e) => e.checkVisibility());
        const above = innerHeight - window.mock.dock.height;
        return [
          { text: card.textContent, animations: document.getAnimations().length, parts: parts.map((e) => ({ seen: getComputedStyle(e).opacity, ...e.getBoundingClientRect().toJSON() })), above },
          document.querySelectorAll('[data-part=app]')[nth].getAttribute('aria-label') ?? document.querySelectorAll('[data-part=app]')[nth].textContent,
          window.mock.told.setRegion.rects,
        ];
      }, second);
      assert.ok(card.text.includes(name.split(/[,:(]/)[0].trim()), `the card of ${name}, not ${card.text.slice(0, 40)}`);
      assert.equal(card.animations, 0);
      for (const part of card.parts) {
        assert.equal(part.seen, '1');
        const [x, y] = [part.x + part.width / 2, part.y + part.height / 2 - card.above];
        assert.ok(rects.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height), 'the window exists there');
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(SETTLE);
      assert.equal(await openCard(page), 0);
    }
  },
  async 'nothing moves or ticks at rest'(page) {
    await page.evaluate(() => { window.mock.music.sessions[0].playing = false; window.mock.sendIsland('music'); });
    await page.waitForTimeout(SETTLE);
    const frames = await page.evaluate(async () => {
      let changes = 0;
      new MutationObserver((list) => (changes += list.length)).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      await new Promise((done) => setTimeout(done, 1500));
      return { changes, animations: document.getAnimations().length };
    });
    // The minute may turn while we watch.
    assert.ok(frames.changes <= 4, `${frames.changes} changes`);
    assert.equal(frames.animations, 0);
  },
};

const wanted = process.argv[2] ?? '';
const browser = await chromium.launch({ executablePath });
const queue = Object.entries(checks).filter(([name]) => name.includes(wanted));
let failed = 0;
await Promise.all(
  Array.from({ length: 5 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [name, run] = next;
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
      page.setDefaultTimeout(5000);
      page.setDefaultNavigationTimeout(30000);
      const problems = [];
      page.on('pageerror', (error) => problems.push(error.message.split('\n')[0]));
      try {
        await page.goto(`${BASE}/index.html?theme=${THEME}&mode=dark`, { waitUntil: 'load' });
        await page.waitForSelector('main .island .row');
        await page.waitForTimeout(400);
        await run(page);
        assert.deepEqual(problems, []);
        console.log(`ok    ${name}`);
      } catch (error) {
        failed += 1;
        console.log(`FAIL  ${name}\n      ${error.message.split('\n').slice(0, 6).join('\n      ')}${problems.length ? `\n      page: ${problems[0]}` : ''}`);
      }
      await page.close();
    }
  }),
);
await browser.close();
process.exitCode = failed ? 1 : 0;
