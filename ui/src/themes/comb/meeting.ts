/** An app a card stands on: its middle from the left edge of the island, and whether it is in the lower row. */
export interface Foot {
  readonly at: number;
  readonly low: boolean;
}

/** How long a card takes to let go of one app, and then to join the next one, in ms. The apps in comb.css keep the same time. */
export const PART = 60;
export const MEET = 60;

const NOWHERE: Foot = { at: 0, low: true };

/** Which app a card is joined to. It never slides from one to the other: it lets go of the first, and then there is the second. */
export class Meeting {
  #last = NOWHERE;
  #next = NOWHERE;
  #since = -Infinity;
  /** How far it was joined to the last one when it began to let go. */
  #joined = 1;

  set(foot: Foot): void {
    this.#next = foot;
    this.#since = -Infinity;
  }

  /** Whether that is another app. */
  go(foot: Foot, now: number): boolean {
    if (foot.at === this.#next.at && foot.low === this.#next.low) return false;
    const { out, ...last } = this.at(now);
    this.#last = last;
    this.#joined = out;
    this.#since = now;
    this.#next = foot;
    return true;
  }

  at(time: number): Foot & { readonly out: number } {
    const gone = time - this.#since;
    if (gone < PART) return { ...this.#last, out: this.#joined * (1 - (Math.max(0, gone) / PART) ** 2) };
    return { ...this.#next, out: 1 - (1 - Math.min(1, (gone - PART) / MEET)) ** 2 };
  }
}
