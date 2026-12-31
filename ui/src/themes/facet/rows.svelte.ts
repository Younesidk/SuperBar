import { SvelteMap } from 'svelte/reactivity';
import type { Message } from '../contract';
import { CREST, crestOf, HUSH, RIDGE, SEAM, type Crest } from './stone';

/** What stands in a row, read from the page: a widget tells its theme only one message, and here every stone has its own. */
export interface Reading {
  /** The middle of every seam half way up the row, as a part of its width. */
  readonly cuts: readonly number[];
  /** For every stone that counts something how high its peak is, in px. */
  readonly peaks: readonly number[];
  /** Which of them run out. */
  readonly low: readonly boolean[];
  /** On the stones of the system: where the charge of this PC stands, and how much of the day is over. */
  readonly at: readonly [charge: number, day: number];
}

export const NOTHING: Reading = { cuts: [], peaks: [], low: [], at: [CREST, 0.5] };
/** The outline needs it too. */
export const rows = new SvelteMap<string, Reading>();

const same = (a: Reading, b: Reading) => JSON.stringify(a) === JSON.stringify(b);

const LEAST = 4;
const tallFor = (level: number) => LEAST + Math.round((RIDGE - LEAST) * level) || LEAST;
/** Processor and memory move their peaks in few steps: with each one the window is larger than the dock for a moment. */
const STEPS = 6;
/** So much past the end of a step counts as the next one. */
const EDGE = 0.03;
/** A peak goes up at once. It comes down when nothing has reached it for this long, in ms. */
const HOLD = 8000;

class Gauge {
  step = -1;
  #most = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** `fell` is called when it has come down by itself. */
  read(value: number, fell: () => void): number {
    const inside = this.step >= 0 && value > this.step / STEPS - EDGE && value < (this.step + 1) / STEPS + EDGE;
    const step = inside ? this.step : Math.min(STEPS - 1, Math.floor(value * STEPS));
    this.#most = Math.max(this.#most, step);
    if (step >= this.step) {
      this.stop();
      this.step = step;
    } else if (this.#timer === undefined) {
      this.#most = step;
      this.#timer = setTimeout(() => {
        this.stop();
        this.step = this.#most;
        fell();
      }, HOLD);
    }
    return LEAST + ((RIDGE - LEAST) * this.step) / (STEPS - 1);
  }

  stop(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
  }
}

/** Reads one row whenever something on it changes. */
export class RowReader {
  readonly #id: string;
  readonly #row: HTMLElement;
  readonly #told: (reading: Reading) => void;
  readonly #gauges = [new Gauge(), new Gauge()] as const;
  readonly #observer = new MutationObserver(() => this.read());
  #last = NOTHING;

  constructor(id: string, row: HTMLElement, told: (reading: Reading) => void) {
    this.#id = id;
    this.#row = row;
    this.#told = told;
    this.#observer.observe(row, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style'] });
  }

  read(): void {
    const next = this.#look();
    if (same(next, this.#last)) return;
    this.#last = next;
    rows.set(this.#id, next);
    this.#told(next);
  }

  stop(): void {
    this.#observer.disconnect();
    for (const gauge of this.#gauges) gauge.stop();
  }

  #look(): Reading {
    const wide = this.#row.offsetWidth;
    if (wide === 0) return this.#last;
    /** From the left end of the row, wherever it is on its way. */
    const left = (el: HTMLElement) => {
      let x = 0;
      for (let at: HTMLElement | null = el; at && at !== this.#row; at = at.offsetParent as HTMLElement | null) x += at.offsetLeft;
      return x;
    };
    const part = (x: number) => Number((x / wide).toFixed(4));
    if (this.#id === 'system') {
      const leaf = this.#row.querySelector<HTMLElement>("[data-part='leaf']");
      if (!leaf) return NOTHING;
      const seam = left(leaf) - RIM - SEAM / 2;
      // The peak over the time is where the day is: on the left in the morning. The time on the row changes every minute.
      const day = (new Date().getHours() + 0.5) / 24;
      const charge = this.#row.querySelector<HTMLElement>("[data-morph='percent']");
      if (!charge) return { cuts: [part(seam)], peaks: [], low: [], at: [CREST, day] };
      const peaks = [tallFor(Number.parseInt(charge.textContent, 10) / 100)];
      return { cuts: [part(seam)], peaks, low: [], at: [Number(((left(charge) + charge.offsetWidth / 2) / seam).toFixed(3)), day] };
    }
    const cells = [...this.#row.querySelectorAll<HTMLElement>("[data-part='cell']")];
    const ends = cells.map((cell) => left(cell) + cell.offsetWidth);
    const levels = cells.map((cell) => {
      const known = !Number.isNaN(Number.parseInt(cell.querySelector('b')?.textContent ?? '', 10));
      return known ? Number(cell.querySelector<HTMLElement>("[data-part='ground'] > i")?.style.getPropertyValue('--v')) || 0 : null;
    });
    const peaks = levels.map((level, i) => {
      if (level === null) return 0;
      return this.#id === 'load' ? this.#gauges[i === 0 ? 0 : 1].read(level, () => this.read()) : tallFor(level);
    });
    return {
      cuts: ends.filter((end) => end + 2 * SEAM < wide).map((end) => part(end + SEAM / 2)),
      peaks,
      low: cells.map((cell) => cell.matches('.low, .empty')),
      at: NOTHING.at,
    };
  }
}

/** Between the edge of the stone with the time and the leaf on it. */
const RIM = 6;

/** Every stone of an island with its peak, from left to right. */
export function crestsOf(id: string, message: Message, { cuts, peaks, low, at }: Reading): readonly Crest[] {
  const { tone, value } = message;
  const plain: Crest = { tone: 'plain', at: crestOf[id] ?? 0.5, tall: RIDGE * HUSH };
  const warn: Crest = { tone: 'warn', at: CREST, tall: RIDGE };
  if (cuts.length === 0) return [tone === 'plain' ? plain : { tone, at: tone === 'part' ? value : plain.at, tall: RIDGE }];
  if (id === 'system') {
    const [tall] = peaks;
    const quick: Crest = tall === undefined ? { ...plain, at: CREST } : { tone: 'set', at: at[0], tall };
    return [tone === 'warn' ? warn : quick, { tone: 'set', at: Math.min(0.88, Math.max(0.12, at[1])), tall: RIDGE }];
  }
  const most = Math.max(...peaks);
  return [...cuts, 1].map((_, i): Crest => {
    const tall = peaks[i];
    // What is not a cell is a word about one, or how many more there are.
    if (tall === undefined) return plain;
    if (low[i] || (id === 'load' && tone === 'warn' && tall === most)) return warn;
    return { tone: 'set', at: CREST, tall };
  });
}
