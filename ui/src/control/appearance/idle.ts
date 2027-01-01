/** An idle moment shorter than this belongs to something that is about to be drawn. */
const LEAST_MS = 12;
/** On a busy PC the turn comes anyway. */
const PATIENCE_MS = 400;

/** The clock and the times in the docks. */
const FIGURES = ['400 16px Hack', '700 16px Hack'];

/** One thing after the other, each when the browser has nothing else to do. */
export class IdleQueue {
  #jobs: (() => unknown)[] = [];
  #asked: number | null = null;
  #begun = false;
  #stopped = false;

  constructor() {
    void this.#begin();
  }

  add(job: () => unknown): void {
    this.#jobs.push(job);
    if (this.#begun && this.#asked === null) this.#ask();
  }

  stop(): void {
    this.#stopped = true;
    this.#jobs = [];
    if (this.#asked !== null) cancelIdleCallback(this.#asked);
  }

  /** The window is shown as soon as the page has its letters, see main.ts. Before that, every job would make it come later. */
  async #begin(): Promise<void> {
    // Not before the page itself has asked for its letters. Until then none are missing, and the ones below would hold up the window.
    await new Promise(requestAnimationFrame);
    await document.fonts.ready;
    await Promise.allSettled(FIGURES.map((font) => document.fonts.load(font)));
    this.#begun = true;
    if (this.#jobs.length > 0 && !this.#stopped) this.#ask();
  }

  #ask(): void {
    this.#asked = requestIdleCallback((moment) => void this.#next(moment), { timeout: PATIENCE_MS });
  }

  async #next(moment: IdleDeadline): Promise<void> {
    if (moment.didTimeout || moment.timeRemaining() >= LEAST_MS) await this.#jobs.shift()?.();
    if (this.#stopped) return;
    this.#asked = null;
    if (this.#jobs.length > 0) this.#ask();
  }
}
