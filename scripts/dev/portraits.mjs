/**
 * The pictures of every theme for THEMES.md: at rest, with a card open, and all of them under each other.
 *
 *   node scripts/dev/portraits.mjs [theme,theme]     PORT=5320, pictures in docs/themes
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const BASE = `http://127.0.0.1:${process.env.PORT ?? 5320}`;
const OUT = 'docs/themes';
const WIDTH = 1720, HEIGHT = 700;
const browsers = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const executablePath = [
  join(browsers, 'chromium_headless_shell-1248', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
  join(browsers, 'chromium-1248', 'chrome-win64', 'chrome.exe'),
].find(existsSync);

const browser = await chromium.launch({ executablePath });
mkdirSync(OUT, { recursive: true });

async function open(query, wall, scale = 1) {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: scale });
  await page.goto(`${BASE}/?${query}`, { waitUntil: 'load' });
  await page.waitForSelector('.stage .island .row');
  await page.evaluate(async (wall) => {
    const { paint } = await import('/playground/walls.ts');
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:-1';
    paint(canvas, wall, innerWidth, innerHeight);
    document.body.prepend(canvas);
  }, wall);
  await page.waitForTimeout(900);
  return page;
}
/** From the highest thing in the window down to the edge of the screen. */
async function shoot(page, air = 26, least = 0) {
  const top = await page.evaluate(() => Math.min(...window.mock.told.setRegion.rects.map((r) => r.y)));
  const y = Math.max(0, Math.min(HEIGHT - least, top + HEIGHT - 680 - air));
  return page.screenshot({ clip: { x: 0, y, width: WIDTH, height: HEIGHT - y } });
}

const first = await open('', 'dark');
const all = await first.evaluate(async () =>
  [...(await import('/src/themes/index.ts')).themes.values()].sort((a, b) => a.order - b.order).map(({ id, name }) => ({ id, name })));
const wanted = process.argv[2]?.split(',');
const strips = [];
await Promise.all(all.filter(({ id }) => !wanted || wanted.includes(id)).map(async ({ id, name }) => {
  const dark = await open(`theme=${id}&mode=dark&hue=205&chroma=0.08&load`, 'dark');
  const rest = await shoot(dark, 26, 128);
  writeFileSync(join(OUT, `${id}.png`), rest);
  strips.push({ id, name, data: rest.toString('base64') });
  await dark.locator('[data-island="music"] .hit').dispatchEvent('click', { detail: 1 });
  await dark.waitForTimeout(1200);
  writeFileSync(join(OUT, `${id}-open.png`), await shoot(dark));
  await dark.close();
  const light = await open(`theme=${id}&mode=light&hue=48&chroma=0.09&load`, 'light');
  await light.locator('[data-island="system"] .hit').dispatchEvent('click', { detail: 1 });
  await light.waitForTimeout(1200);
  writeFileSync(join(OUT, `${id}-light.png`), await shoot(light));
  await light.close();
}));
strips.sort((a, b) => all.findIndex((t) => t.id === a.id) - all.findIndex((t) => t.id === b.id));
const sheet = await first.evaluate(async (strips) => {
  const images = await Promise.all(strips.map(async ({ data }) => createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())));
  const canvas = new OffscreenCanvas(images[0].width, images.reduce((sum, i) => sum + i.height + 6, -6));
  const ink = canvas.getContext('2d');
  let y = 0;
  for (const image of images) {
    ink.drawImage(image, 0, y);
    y += image.height + 6;
  }
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}, strips);
if (!wanted) writeFileSync(join(OUT, 'all.png'), Buffer.from(sheet, 'base64'));
await browser.close();
console.log(strips.map((s) => s.id).join(' '), `in ${OUT}`);
