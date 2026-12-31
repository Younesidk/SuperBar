/** Four desktops, painted on a canvas at any size. Deterministic, so screenshots can be compared. */

export type Wall = 'light' | 'dark' | 'busy' | 'neon';
export const walls: readonly Wall[] = ['light', 'dark', 'busy', 'neon'];

type Ctx = CanvasRenderingContext2D;

function random(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wash(ctx: Ctx, w: number, h: number, stops: [number, string][]) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  for (const [at, colour] of stops) g.addColorStop(at, colour);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** A soft horizon built from a few slow waves. */
function ridge(rand: () => number, base: number, height: number, scale: number) {
  const waves = Array.from({ length: 4 }, (_, i) => ({
    a: (height / (i + 1)) * (0.5 + rand()),
    f: ((i + 1) * (0.6 + rand() * 0.8)) / scale,
    p: rand() * Math.PI * 2,
  }));
  return (x: number) => base - waves.reduce((sum, { a, f, p }) => sum + a * Math.sin(x * f + p), 0);
}

function fillBelow(ctx: Ctx, w: number, h: number, line: (x: number) => number, fill: string | CanvasGradient) {
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 4) ctx.lineTo(x, line(x));
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Dunes on a hazy morning. */
function light(ctx: Ctx, w: number, h: number) {
  const rand = random(11);
  wash(ctx, w, h, [[0, '#f7e6d8'], [0.45, '#fbeee0'], [1, '#f3d3bb']]);
  ctx.fillStyle = '#fff8ee';
  ctx.beginPath();
  ctx.arc(w * 0.69, h * 0.36, h * 0.105, 0, Math.PI * 2);
  ctx.fill();
  const tones: [string, string][] = [
    ['#f3dcc9', '#efcfb8'], ['#eecbb1', '#e8b999'], ['#e7b493', '#dd9d7a'], ['#dc9b77', '#cf8360'], ['#efc3a2', '#e2a380'],
  ];
  for (const [i, [top, bottom]] of tones.entries()) {
    const base = h * (0.52 + i * 0.105);
    const line = ridge(rand, base, h * 0.045, 420 + i * 60);
    const g = ctx.createLinearGradient(0, base - h * 0.09, 0, base + h * 0.28);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    fillBelow(ctx, w, h, line, g);
    // The lee side of each dune, in shade.
    const lee = ridge(rand, base + h * 0.05, h * 0.05, 300 + i * 40);
    ctx.save();
    ctx.globalAlpha = 0.13;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 4) ctx.lineTo(x, Math.max(line(x), lee(x)));
    for (let x = w; x >= 0; x -= 4) ctx.lineTo(x, Math.max(line(x), lee(x) + h * 0.05 * (1 + Math.sin(x / 260 + i))));
    ctx.closePath();
    ctx.fillStyle = '#8d4a35';
    ctx.fill();
    ctx.restore();
  }
}

/** A fjord at night, with a little aurora. */
function dark(ctx: Ctx, w: number, h: number) {
  const rand = random(5);
  wash(ctx, w, h, [[0, '#04141c'], [0.45, '#0b3440'], [0.62, '#17545a'], [1, '#06181f']]);
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = `rgba(220,245,240,${0.15 + rand() * 0.6})`;
    const r = rand() * 1.2 + 0.3;
    ctx.fillRect(rand() * w, rand() * h * 0.5, r, r);
  }
  ctx.save();
  ctx.filter = `blur(${Math.round(h / 28)}px)`;
  for (let i = 0; i < 3; i++) {
    const line = ridge(rand, h * (0.26 + i * 0.07), h * 0.07, 330);
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) ctx.lineTo(x, line(x));
    ctx.strokeStyle = ['rgba(70,220,180,.36)', 'rgba(40,190,190,.32)', 'rgba(120,235,170,.2)'][i]!;
    ctx.lineWidth = h * 0.055;
    ctx.stroke();
  }
  ctx.restore();
  const tones = ['#124049', '#0d323b', '#09252d'];
  const water = h * 0.74;
  for (const [i, tone] of tones.entries()) {
    const line = ridge(rand, h * (0.56 + i * 0.06), h * (0.07 - i * 0.012), 170 + i * 30);
    const jag = ridge(rand, 0, h * 0.012, 26);
    fillBelow(ctx, w, water, (x) => Math.min(water, line(x) + jag(x)), tone);
  }
  const g = ctx.createLinearGradient(0, water, 0, h);
  g.addColorStop(0, '#14505a');
  g.addColorStop(0.35, '#0b333c');
  g.addColorStop(1, '#051519');
  ctx.fillStyle = g;
  ctx.fillRect(0, water, w, h - water);
  for (let i = 0; i < 190; i++) {
    const depth = rand();
    ctx.fillStyle = `rgba(120,230,210,${0.05 + (1 - depth) * 0.13})`;
    ctx.fillRect(w * (0.2 + rand() * 0.65) - 40, water + 4 + depth * depth * (h - water), 30 + depth * 190, 1 + depth * 2);
  }
}

/** A thicket: hundreds of leaves and a few loud flowers. */
function busy(ctx: Ctx, w: number, h: number) {
  const rand = random(23);
  ctx.fillStyle = '#0c2a1c';
  ctx.fillRect(0, 0, w, h);
  const greens = ['#14532d', '#1f7a3d', '#2f9e4f', '#68b84a', '#9ccc3c', '#0f6b4f', '#17875c', '#c9dc6a'];
  const leaf = (x: number, y: number, length: number, angle: number, colour: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(length * 0.3, -length * 0.3, length * 0.75, -length * 0.22, length, 0);
    ctx.bezierCurveTo(length * 0.75, length * 0.22, length * 0.3, length * 0.3, 0, 0);
    ctx.fill();
    ctx.strokeStyle = 'rgba(4,30,16,.35)';
    ctx.lineWidth = Math.max(1, length * 0.014);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(length * 0.96, 0);
    for (let i = 1; i < 6; i++) {
      const at = (length * i) / 6.5;
      ctx.moveTo(at, 0);
      ctx.lineTo(at + length * 0.13, -length * 0.14);
      ctx.moveTo(at, 0);
      ctx.lineTo(at + length * 0.13, length * 0.14);
    }
    ctx.stroke();
    ctx.restore();
  };
  const flower = (x: number, y: number, r: number, colour: string, heart: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * 6);
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.ellipse(r * 0.6, 0, r * 0.55, r * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = heart;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.27, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  const unit = h / 1080;
  for (let layer = 0; layer < 3; layer++) {
    for (let i = 0; i < 260; i++) {
      const colour = greens[Math.min(greens.length - 1, Math.floor(rand() * (3 + layer * 2.6)))]!;
      leaf(rand() * w * 1.1 - w * 0.05, rand() * h * 1.1 - h * 0.05, (90 + rand() * 130 - layer * 20) * unit, rand() * Math.PI * 2, colour);
    }
    for (let i = 0; i < 16; i++) {
      const [colour, heart] = [['#ff5d8f', '#ffe27a'], ['#ff8a3d', '#5b1d2e'], ['#fff3d6', '#f2a71b'], ['#d63384', '#ffd84d']][Math.floor(rand() * 4)] as [string, string];
      flower(rand() * w, rand() * h, (26 + rand() * 34) * unit, colour, heart);
    }
  }
}

/** Nearly all black, with a small neon sign in the middle. */
function neon(ctx: Ctx, w: number, h: number) {
  ctx.fillStyle = '#050407';
  ctx.fillRect(0, 0, w, h);
  const s = h / 1080;
  const tube = (colour: string, width: number, path: (c: Ctx) => void) => {
    for (const [blur, extra, alpha] of [[40, 10, 0.5], [16, 4, 0.7], [0, 0, 1]] as const) {
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(s, s);
      if (blur) ctx.filter = `blur(${blur * s}px)`;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = blur ? colour : '#fff';
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.lineWidth = width + extra;
      ctx.beginPath();
      path(ctx);
      ctx.stroke();
      if (!blur) {
        ctx.strokeStyle = colour;
        ctx.globalAlpha = 0.82;
        ctx.stroke();
      }
      ctx.restore();
    }
  };
  tube('#ff2bd0', 9, (c) => c.arc(-96, -14, 66, 0, Math.PI * 2));
  tube('#ff2bd0', 9, (c) => {
    c.moveTo(20, 48);
    c.lineTo(86, -74);
    c.lineTo(152, 48);
    c.closePath();
  });
  tube('#18e0ff', 8, (c) => {
    c.moveTo(-190, 96);
    for (let i = 1; i <= 8; i++) c.lineTo(-190 + i * 48, i % 2 ? 72 : 96);
  });
  tube('#b6ff3a', 8, (c) => {
    c.moveTo(206, -60);
    c.lineTo(206, 20);
    c.moveTo(166, -20);
    c.lineTo(246, -20);
  });
}

const painters: Record<Wall, (ctx: Ctx, w: number, h: number) => void> = { light, dark, busy, neon };

/** Paints the wall and returns a small copy of its pixels for the seed colour. */
export function paint(canvas: HTMLCanvasElement, wall: Wall, w: number, h: number): Uint8ClampedArray {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  painters[wall](ctx, w, h);
  const small = document.createElement('canvas');
  small.width = 96;
  small.height = 54;
  const s = small.getContext('2d', { willReadFrequently: true })!;
  s.imageSmoothingQuality = 'high';
  s.drawImage(canvas, 0, 0, 96, 54);
  return s.getImageData(0, 0, 96, 54).data;
}
