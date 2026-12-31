import { tick } from 'svelte';
import type { Dock } from '$design/dock.svelte';
import { clock, play, reducedMotion, REDUCED_FADE } from '$design/motion';
import { Spring, type SpringSpec } from '$design/spring';
import type { Theme } from '../themes/contract';
import './change.css';
import { formOf, Melt, type Form } from './melt';
import type { Part } from './region';

/** Everything goes to its new place on this one spring: the shape, the islands and what is on them. */
const SPRING: SpringSpec = { period: 400, ratio: 0.84 };
const JOURNEY = new Spring(SPRING, 0, 1);
/** Until nothing is visibly out of place, in ms. */
export const CHANGE_MS = Math.round(JOURNEY.settle(0.002));
/** The old pieces lie on the plain shape until it has begun to move, and the new ones come when it is nearly there. */
const OLD_GOES = 110;
const NEW_COMES = [CHANGE_MS * 0.42, CHANGE_MS * 0.3] as const;
/** From here on the plain shape is only a shadow behind the new pieces, and leaves. */
const NEW_THERE = 0.72;
/** Moments the window has room for, on the way. */
const MOMENTS = [0.12, 0.26, 0.4, 0.55, 0.7, 0.85, 1.03];
const LOOSE = 4;

/** What was where before the change. */
type Places = ReadonlyMap<Element, DOMRect>;

interface Running {
  readonly melt: Melt;
  readonly start: number;
  readonly canvas: HTMLCanvasElement;
  readonly colour: string;
  readonly ghost: HTMLElement;
  readonly scope: HTMLElement;
  readonly animations: readonly Animation[];
  frame: number;
}

/**
 * A dock putting on another theme. For half a second there is one plain sheet in the shape of the dock. The old pieces
 * fade into it, it takes on the new shape, and the new pieces appear on it. What is on the islands is never away: it
 * travels from its old place to the new one.
 */
export class Change {
  readonly #dock: Dock;
  readonly #stage: () => HTMLElement;
  #running: Running | null = null;
  #latest = 0;
  /** All shapes on the way, for the window. */
  passing = $state.raw<readonly Part[]>([]);
  /** Between two themes, with nothing in its place yet. It is over before anything is drawn. */
  preparing = $state(false);

  constructor(dock: Dock, stage: () => HTMLElement) {
    this.#dock = dock;
    this.#stage = stage;
  }

  get running(): boolean {
    return this.#running !== null;
  }

  /** `seen` is false where nobody is looking: then the new theme is simply there. */
  async to(theme: Theme, seen = true): Promise<void> {
    const dock = this.#dock;
    if (theme === dock.theme) return;
    const mine = ++this.#latest;
    const stage = this.#stage();
    const scope = stage.querySelector<HTMLElement>(':scope > .scope:not(.ghost)')!;
    const still = reducedMotion();
    const now = clock();

    // What is on the screen at this moment, also half way through another change.
    const before = seen && !still ? this.#form(now) : null;
    // Asked for now, because later it would cost another look at the whole page.
    const colour = getComputedStyle(scope).getPropertyValue('--surface');
    const places = before && placesIn(scope);
    const ghost = seen ? this.#ghost(scope, still) : null;
    this.#clear();

    // The new theme, without anything moving by itself.
    this.preparing = true;
    scope.dataset.changing = '';
    dock.held = null;
    dock.close();
    dock.theme = theme;
    dock.pace = SPRING;
    await tick();
    // An app more or less can fit, which makes the row another width.
    for (let round = 0, width = NaN; round < 4 && width !== this.#width(); round++) {
      width = this.#width();
      dock.remeasure();
      await tick();
    }
    if (mine !== this.#latest) return;
    this.preparing = false;
    if (!ghost) {
      void scope.offsetWidth;
      delete scope.dataset.changing;
      return;
    }

    const bottom = dock.theme.geometry.bottom;
    ghost.style.bottom = `${Number(ghost.dataset.bottom) - bottom}px`;
    stage.prepend(ghost);
    if (!before || !places) {
      delete scope.dataset.changing;
      const animations = [
        play(ghost, [{ opacity: 1 }, { opacity: 0 }], { duration: REDUCED_FADE, fill: 'both' }, now),
        play(scope, [{ opacity: 0 }, { opacity: 1 }], { duration: REDUCED_FADE, fill: 'both' }, now),
      ];
      return this.#run({ melt: new Melt(EMPTY, EMPTY), start: now, canvas: document.createElement('canvas'), colour, ghost, scope, animations, frame: 0 });
    }

    const melt = new Melt(before, formOf(dock.theme.outline(dock.view()), dock.view()));
    this.passing = MOMENTS.flatMap((t, i) => melt.at(t, LOOSE).map((points, k) => partOf(`~${i} ${k}`, points, bottom)));
    const canvas = this.#canvas(melt.top + 12, bottom);
    stage.prepend(canvas);
    const goes = ghost.style.opacity === '' ? 1 : Number(ghost.style.opacity);
    const animations = [
      play(ghost, [{ opacity: goes }, { opacity: 0 }], { duration: OLD_GOES, fill: 'both' }, now),
      play(canvas, [{ opacity: 1 }, { opacity: 1, offset: NEW_THERE }, { opacity: 0 }], { duration: CHANGE_MS, fill: 'both' }, now),
      ...travel(placesIn(scope), places, now),
    ];
    // Measured with everything in its new place; from here on hover and the like may move again.
    delete scope.dataset.changing;
    scope.dataset.appearing = '';
    scope.style.setProperty('--appear', `${NEW_COMES[1].toFixed()}ms linear ${NEW_COMES[0].toFixed()}ms`);
    this.#run({ melt, start: now, canvas, colour, ghost, scope, animations, frame: 0 });
  }

  #width(): number {
    return [...this.#dock.layout.rects.values()].reduce((sum, rect) => sum + rect.w, 0);
  }

  #form(now: number): Form {
    const running = this.#running;
    if (running) return running.melt.form(JOURNEY.at(now - running.start).position);
    const view = this.#dock.view();
    // An open card is gone with the first frame; what changes its shape is the dock without it.
    const closed = { ...view, islands: view.islands.map((i) => ({ ...i, ...i.rest, open: false, perch: null })) };
    return formOf(this.#dock.theme.outline(closed), closed);
  }

  /** A picture of the dock as it was, without a life of its own. */
  #ghost(scope: HTMLElement, whole: boolean): HTMLElement {
    const ghost = scope.cloneNode(true) as HTMLElement;
    ghost.classList.add('ghost');
    ghost.classList.toggle('bare', !whole);
    ghost.inert = true;
    ghost.ariaHidden = 'true';
    ghost.dataset.bottom = String(this.#dock.theme.geometry.bottom);
    const seen = scope.querySelector("[data-part='surface']");
    if (this.#running && seen) ghost.style.opacity = getComputedStyle(seen).opacity;
    return ghost;
  }

  #canvas(height: number, bottom: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    const { viewport, dpr } = this.#dock;
    canvas.className = 'melt';
    canvas.width = Math.ceil(viewport * dpr);
    canvas.height = Math.ceil(height * dpr);
    canvas.style.cssText = `width:${viewport}px;height:${canvas.height / dpr}px;bottom:${-bottom}px`;
    return canvas;
  }

  #run(running: Running): void {
    this.#running = running;
    const { canvas, colour, melt, start } = running;
    const pen = canvas.isConnected ? canvas.getContext('2d') : null;
    if (pen) {
      const { dpr } = this.#dock;
      const draw = () => {
        const passed = clock() - start;
        pen.setTransform(1, 0, 0, 1, 0, 0);
        pen.clearRect(0, 0, canvas.width, canvas.height);
        pen.setTransform(dpr, 0, 0, -dpr, 0, canvas.height);
        pen.fillStyle = colour;
        pen.beginPath();
        for (const points of melt.at(JOURNEY.at(passed).position)) {
          for (const [i, { x, y }] of points.entries()) if (i === 0) pen.moveTo(x, y); else pen.lineTo(x, y);
          pen.closePath();
        }
        pen.fill();
        if (passed < CHANGE_MS) running.frame = requestAnimationFrame(draw);
      };
      draw();
    }
    void Promise.all(running.animations.map((animation) => animation.finished)).then(
      () => this.#running === running && this.#clear(),
      () => {}, // Another change took over.
    );
  }

  #clear(): void {
    const running = this.#running;
    this.#running = null;
    if (!running) return;
    cancelAnimationFrame(running.frame);
    for (const animation of running.animations) animation.cancel();
    running.canvas.remove();
    running.ghost.remove();
    delete running.scope.dataset.appearing;
    // A canvas keeps its memory until somebody collects it.
    running.canvas.width = 0;
    this.passing = [];
  }

  /** The page goes away. */
  stop(): void {
    this.#latest++;
    this.#clear();
  }
}

const EMPTY: Form = { pieces: [], stops: [] };

function partOf(key: string, points: Part['points'] & {}, bottom: number): Part {
  const xs = points.map((p) => p.x);
  const x = Math.min(...xs);
  return { key, x, w: Math.max(...xs) - x, h: Math.max(...points.map((p) => p.y)) - bottom, points };
}

const APPS = "[data-part='start'], [data-part='app'], [data-part='more']";
const ON_APPS = `:is(${APPS}) > [data-part]`;
const PICTURE = "svg, img, canvas, [data-morph='art'], [data-part='icon'], [data-part='glyph'], [data-part='badge']";
/** Plain areas under something, which may change in width and height on their own. */
const AREA = "[data-stretch], [data-fade='ground']";
/** Things that travel as one: those, and what already travels as one between row and card. */
const WHOLE = `${PICTURE}, [data-morph], [data-fade]`;
/** Not on the row, or not there to be seen. */
const APART = ".hit, [data-part='names']";

function placesIn(scope: HTMLElement): Places {
  const found = new Map<Element, DOMRect>();
  const visit = (el: Element) => {
    if (el.matches(APART)) return;
    if (el.childElementCount === 0 || el.matches(WHOLE) || [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim()))
      found.set(el, el.getBoundingClientRect());
    else for (const child of el.children) visit(child);
  };
  for (const row of scope.querySelectorAll("[data-part='row']"))
    if (row.querySelector("[data-part='start']")) for (const el of row.querySelectorAll(ON_APPS)) found.set(el, el.getBoundingClientRect());
    else visit(row);
  return found;
}

/** From where everything was to where it is now. Only what the compositor can do by itself. */
function travel(after: Places, before: Places, now: number): Animation[] {
  const easing = JOURNEY.easing(CHANGE_MS);
  const [delay, duration] = NEW_COMES;
  return [...after].flatMap(([el, is]) => {
    const was = before.get(el);
    if (is.width === 0 || is.height === 0) return [];
    const { opacity, translate, scale } = getComputedStyle(el);
    if (!was || was.width === 0 || was.height === 0) return [play(el, [{ opacity: 0 }, { opacity }], { delay, duration, fill: 'backwards' }, now)];
    // Words keep the size of their letters, and a longer line begins where the shorter one did.
    const area = el.matches(AREA);
    const centred = area || el.matches(PICTURE);
    const tall = centred ? was.height / is.height : 1;
    const wide = area ? was.width / is.width : tall;
    const dx = centred ? was.x + was.width / 2 - is.x - is.width / 2 : was.x - is.x;
    const dy = was.y + was.height / 2 - is.y - is.height / 2;
    if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3 && Math.abs(wide - 1) < 0.01 && Math.abs(tall - 1) < 0.01) return [];
    const [x = '0px', y = '0px'] = translate === 'none' ? [] : translate.split(' ');
    const [sx = 1, sy = sx] = scale === 'none' ? [] : scale.split(' ').map(Number);
    const frames = [
      { translate: `calc(${x} + ${dx.toFixed(2)}px) calc(${y} + ${dy.toFixed(2)}px)`, scale: `${sx * wide} ${sy * tall}` },
      { translate: `${x} ${y}`, scale: `${sx} ${sy}` },
    ];
    return [play(el, frames, { duration: CHANGE_MS, easing }, now)];
  });
}
