<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * A slider without a look: pointer, wheel, keyboard and screen reader. The value is in `--v`, 0 to 1, so
   * the look is drawn by `children` with nothing but transforms.
   */
  interface Props {
    value: number;
    label: string;
    /** What a screen reader says for the value. */
    text?: string;
    step?: number;
    disabled?: boolean;
    onchange: (value: number) => void;
    /** The hand let go, or a key or the wheel moved it. */
    oncommit?: (value: number) => void;
    class?: string;
    children: Snippet;
  }

  const { value, label, text, step = 0.02, disabled = false, onchange, oncommit, class: extra = '', children }: Props = $props();

  let el: HTMLElement;
  let held = $state(false);
  let last = 0;

  function set(v: number, done: boolean) {
    last = Math.min(1, Math.max(0, v));
    onchange(last);
    if (done) oncommit?.(last);
  }

  function drag(event: PointerEvent) {
    const box = el.getBoundingClientRect();
    set((event.clientX - box.left) / box.width, false);
  }

  function down(event: PointerEvent) {
    if (event.button !== 0 || disabled) return;
    held = true;
    el.setPointerCapture(event.pointerId);
    drag(event);
  }

  function release() {
    if (!held) return;
    held = false;
    oncommit?.(last);
  }

  function key(event: KeyboardEvent) {
    const move: Record<string, number> = {
      ArrowRight: value + step, ArrowUp: value + step, ArrowLeft: value - step, ArrowDown: value - step,
      PageUp: value + step * 5, PageDown: value - step * 5, Home: 0, End: 1,
    };
    const next = move[event.key];
    if (next === undefined || disabled) return;
    event.preventDefault();
    set(next, true);
  }
</script>

<div
  bind:this={el}
  class={['slider', extra, { held }]}
  role="slider"
  tabindex="0"
  aria-label={label}
  aria-valuemin="0"
  aria-valuemax="100"
  aria-valuenow={Math.round(value * 100)}
  aria-valuetext={text}
  aria-disabled={disabled}
  style:--v={value}
  onpointerdown={down}
  onpointermove={(event) => held && drag(event)}
  onpointerup={release}
  onpointercancel={release}
  onkeydown={key}
  onwheel={(event) => {
    event.stopPropagation();
    if (!disabled) set(value - Math.sign(event.deltaY) * step, true);
  }}
>
  {@render children()}
</div>

<style>
  .slider {
    position: relative;
    touch-action: none;
  }
</style>
