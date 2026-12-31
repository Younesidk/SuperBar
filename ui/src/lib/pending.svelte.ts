/**
 * What the user just set, shown until Windows confirms it. Without it a slider jumps back under the hand, because
 * the old value is still on its way.
 */
export class Pending<T> {
  #value = $state.raw<T>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #next: { value: T } | undefined;
  #busy = false;
  readonly #send: (value: T) => Promise<unknown>;

  constructor(send: (value: T) => Promise<unknown>) {
    this.#send = send;
  }

  /** The value to show, given what Windows says. */
  over(real: T): T {
    return this.#value ?? real;
  }

  set(value: T): void {
    this.#value = value;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => (this.#value = undefined), 800);
    this.#next = { value };
    if (!this.#busy) void this.#drain();
  }

  /** One at a time, and always the latest: a fast hand must not build a queue. */
  async #drain(): Promise<void> {
    this.#busy = true;
    while (this.#next) {
      const { value } = this.#next;
      this.#next = undefined;
      // Failures are shown by whoever sends.
      await this.#send(value).catch(() => {});
    }
    this.#busy = false;
  }
}
