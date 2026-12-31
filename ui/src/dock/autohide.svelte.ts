/** Long enough to cross a gap or overshoot an island without losing the dock. */
const LEAVE_MS = 500;
/** Short, but not zero: a mouse on its way to a second monitor below should not wake the dock. */
const ENTER_MS = 80;

/** Whether the dock is on the screen. Only matters while "hide automatically" is on. */
export class AutoHide {
  /** Reasons to stay: an open island, a menu, the keyboard, a drag. */
  #reasons = new Set<string>();
  #inside = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #enabled = false;
  shown = $state(true);

  enable(enabled: boolean): void {
    if (enabled === this.#enabled) return;
    this.#enabled = enabled;
    this.#review(LEAVE_MS * 2);
  }

  pointer(inside: boolean): void {
    if (inside === this.#inside) return;
    this.#inside = inside;
    this.#review(inside ? (this.shown ? 0 : ENTER_MS) : LEAVE_MS);
  }

  hold(reason: string, active: boolean): void {
    const before = this.#reasons.size;
    if (active) this.#reasons.add(reason);
    else this.#reasons.delete(reason);
    if (this.#reasons.size !== before) this.#review(active ? 0 : LEAVE_MS);
  }

  #review(delay: number): void {
    clearTimeout(this.#timer);
    const wanted = !this.#enabled || this.#inside || this.#reasons.size > 0;
    if (wanted === this.shown) return;
    if (delay === 0 || !this.#enabled) this.shown = wanted;
    else this.#timer = setTimeout(() => (this.shown = wanted), delay);
  }

  stop(): void {
    clearTimeout(this.#timer);
  }
}
