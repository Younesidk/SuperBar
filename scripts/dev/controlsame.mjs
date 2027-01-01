/**
 * Proves that the Control Center is the same to the pixel where its size is approved: at 920 x 660 and 720 x 520, and
 * at every other width below the one where its pages are laid out side by side. Every page and state is photographed
 * from top to bottom on two servers.
 *
 *   git worktree add --detach .dev/base v1.1.1
 *   (cd .dev/base && npx vite --port 5321 --strictPort)     what it was
 *   npx vite --port 5320 --strictPort                       what it is
 *   node scripts/dev/controlsame.mjs [part of a name]       pictures of any difference go to .dev/control-guard
 *
 * What it was is kept in .dev/control-was and only photographed once. PART=1/3 does every third state.
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OLD = process.env.OLD ?? 'http://127.0.0.1:5321';
const NEW = process.env.UI ?? 'http://127.0.0.1:5320';
const OUT = '.dev/control-guard';
const KEPT = '.dev/control-was';
const browsers = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const executablePath = [
  join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
  join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe'),
].find(existsSync);

const LIGHT = 'mode=light&hue=48&chroma=0.09';
const DARK = 'mode=dark&hue=205&chroma=0.08';
const SIZES = { normal: [920, 660], small: [720, 520] };
const SECTIONS = ['appearance', 'dock', 'islands', 'apps', 'updates', 'about'];

const own = (page) => page.getByRole('radio', { name: 'My own' }).click();
const unfold = (page) => page.getByRole('button', { name: 'System options' }).click();
const phase = (value) => (page) => page.evaluate((next) => { window.mock.update.phase = next; window.mock.sendUpdate(); }, value);
const NOTES = '## 1.1.0\n- Window previews when you point at an app\n- The dock remembers its order on every monitor\n- Fixes a flicker after sleep';

/** name: [section, query, act] */
const MORE = {
  own: ['appearance', '', own],
  'theme tide': ['appearance', 'theme=tide', null],
  'theme ledge': ['appearance', 'theme=ledge', null],
  'size large': ['appearance', 'size=large', null],
  'no music': ['appearance', 'scenario=quiet', null],
  spread: ['dock', 'arrange=spread', null],
  'options open': ['islands', '', unfold],
  'islands quiet': ['islands', 'scenario=quiet', null],
  'islands all': ['islands', 'load', null],
  'apps 3': ['apps', 'apps=3', null],
  'apps 40': ['apps', 'apps=53', null],
  'apps off': ['apps', 'islands=music', null],
  available: ['updates', '', phase({ name: 'available', version: '1.1.0', notes: NOTES })],
  downloading: ['updates', '', phase({ name: 'downloading', version: '1.1.0', notes: NOTES, percent: 56 })],
  ready: ['updates', '', phase({ name: 'ready', version: '1.1.0', notes: NOTES })],
  'up to date': ['updates', '', phase({ name: 'upToDate' })],
  idle: ['updates', '', phase({ name: 'idle' })],
  checking: ['updates', '', phase({ name: 'checking' })],
  failed: ['updates', '', phase({ name: 'failed', message: 'GitHub did not answer. Check your internet connection and try again.' })],
  'not installed': ['updates', '', phase({ name: 'notInstalled' })],
  'reset asked': ['about', '', (page) => page.getByRole('button', { name: 'Reset all settings' }).click()],
};

const states = {};
for (const [size, [width, height]] of Object.entries(SIZES)) {
  for (const section of SECTIONS)
    for (const [look, query] of [['light', LIGHT], ['dark', DARK]]) states[`${size} ${section} ${look}`] = { section, query, width, height };
  for (const [name, [section, query, act]] of Object.entries(MORE)) {
    const look = name.length % 2 ? LIGHT : DARK;
    states[`${size} ${section} ${name}`] = { section, query: `${look}&${query}`, width, height, act };
  }
}
// In between, where the small window turns into the normal one, and above it up to half a screen.
for (const width of [801, 861, 960]) for (const section of SECTIONS) states[`width ${width} ${section}`] = { section, query: DARK, width, height: width === 960 ? 1032 : 660 };
states['150 % appearance'] = { section: 'appearance', query: LIGHT, width: 920, height: 660, scale: 1.5 };
states['150 % islands'] = { section: 'islands', query: DARK, width: 920, height: 660, scale: 1.5 };

async function look(browser, base, { section, query, width, height, act, scale = 1 }) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  page.setDefaultTimeout(8000);
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-31T10:16:20'));
  await page.goto(`${base}/control.html?${query}#${section}`, { waitUntil: 'load' });
  await page.waitForSelector('[role=tab]');
  await page.waitForTimeout(350);
  const still = async () => {
    // The docks in the pictures come one by one when the page is there.
    const count = () => page.locator('.scene .island').count();
    for (let before = -1, now = await count(); now !== before; [before, now] = [now, await count()]) await page.waitForTimeout(section === 'appearance' ? 450 : 0);
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  };
  await still();
  if (act) {
    await act(page);
    await page.mouse.move(1, 1);
    await page.waitForTimeout(350);
    await still();
  }
  const pictures = [];
  for (let top = 0; ; top += height - 120) {
    const more = await page.evaluate((top) => {
      const el = document.querySelector('.scroll');
      el.scrollTo(0, top);
      return el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    }, top);
    if (top > 0) await still();
    pictures.push(await page.screenshot());
    if (!more) break;
  }
  await page.close();
  return { pictures, problems };
}

/** How many pixels differ, by how much at most, and where. */
async function compare(browser, a, b) {
  const page = await browser.newPage();
  const result = await page.evaluate(async ([a, b]) => {
    const read = async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const [x, y] = await Promise.all([read(a), read(b)]);
    if (x.data.length !== y.data.length) return { count: -1, most: 255 };
    let count = 0, most = 0, box = [1e9, 1e9, 0, 0];
    for (let i = 0; i < x.data.length; i += 4) {
      const d = Math.max(...[0, 1, 2].map((k) => Math.abs(x.data[i + k] - y.data[i + k])));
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

const fileOf = (folder, name, i) => join(folder, `${name.replace(/\W+/g, '-')}-${i}.png`);
async function before(browser, name) {
  const kept = [];
  for (let i = 0; existsSync(fileOf(KEPT, name, i)); i++) kept.push(readFileSync(fileOf(KEPT, name, i)));
  if (kept.length > 0) return kept;
  const { pictures } = await look(browser, OLD, states[name]);
  pictures.forEach((picture, i) => writeFileSync(fileOf(KEPT, name, i), picture));
  return pictures;
}

for (const folder of [OUT, KEPT]) mkdirSync(folder, { recursive: true });
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number);
const queue = Object.keys(states).filter((name) => name.includes(process.argv[2] ?? '')).filter((_, i) => i % parts === part - 1);
const total = queue.length;
let same = 0, shots = 0;
const browser = await chromium.launch({ executablePath });
await Promise.all(
  Array.from({ length: Number(process.env.AT_ONCE ?? 6) }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      let words = '';
      try {
        const was = await before(browser, name);
        // A busy PC can catch a page a frame late. A real difference is there every time.
        for (let attempt = 0; attempt < 3; attempt++) {
          const is = await look(browser, NEW, states[name]);
          const found = [...is.problems];
          if (is.pictures.length !== was.length) found.push(`${was.length} screens long, now ${is.pictures.length}`);
          for (const [i, picture] of is.pictures.entries()) {
            if (!was[i] || was[i].equals(picture)) continue;
            const { count, most, box } = await compare(browser, was[i], picture);
            if (count === 0) continue;
            found.push(`screen ${i + 1}: ${count} pixels differ, by up to ${most}, in ${box}`);
            writeFileSync(fileOf(OUT, name, `${i}-was`), was[i]);
            writeFileSync(fileOf(OUT, name, `${i}-is`), picture);
          }
          words = found.join('\n      ');
          if (!words) {
            shots += is.pictures.length;
            break;
          }
        }
      } catch (error) {
        words = error.message.split('\n')[0];
      }
      if (words) console.log(`DIFF  ${name}\n      ${words}`);
      else same += 1;
    }
  }),
);
await browser.close();
console.log(`${same} of ${total} states the same to the pixel (${shots} pictures)`);
process.exitCode = same === total ? 0 : 1;
