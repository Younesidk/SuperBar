<script lang="ts" generics="T extends string">
  import type { Snippet } from 'svelte';
  import Icon from '$design/Icon.svelte';
  import type { IconName } from '$design/icons';

  /**
   * One of a few. The chosen one is a leaf of paper that lies in front with the edge lit above it, the same as the
   * tab of this window. A filled seat is kept for things that are on.
   */
  interface Option {
    readonly value: T;
    readonly label: string;
    readonly icon?: IconName;
  }

  interface Props {
    label: string;
    value: T | null;
    options: readonly Option[];
    onchange: (value: T) => void;
    disabled?: boolean;
    /** Drawn above each label. */
    picture?: Snippet<[value: T]>;
  }

  const { label, value, options, onchange, disabled = false, picture }: Props = $props();

  let row: HTMLElement;
  const at = $derived(options.findIndex((option) => option.value === value));
  /** Exactly one of them is in the tab order, even while a value from another version matches none. */
  const stop = $derived(Math.max(0, at));

  function key(event: KeyboardEvent) {
    if (disabled) return;
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!by || event.ctrlKey) return;
    event.preventDefault();
    const buttons = [...row.querySelectorAll('button')];
    const to = (buttons.indexOf(document.activeElement as HTMLButtonElement) + by + options.length) % options.length;
    buttons[to]!.focus();
    onchange(options[to]!.value);
  }
</script>

<div
  class={['choice', { pictured: picture, disabled }]}
  role="radiogroup"
  tabindex="-1"
  aria-label={label}
  aria-disabled={disabled || undefined}
  bind:this={row}
  onkeydown={key}
  style:--at={stop}
  style:--count={options.length}
>
  {#if at >= 0}<i class="leaf" aria-hidden="true"></i>{/if}
  {#each options as option, i (option.value)}
    <button
      role="radio"
      aria-checked={i === at}
      aria-disabled={disabled || undefined}
      tabindex={disabled ? -1 : i === stop ? 0 : -1}
      onclick={() => !disabled && option.value !== value && onchange(option.value)}
    >
      {#if picture}{@render picture(option.value)}{/if}
      <span class="words">
        {#if option.icon}<Icon name={option.icon} size={20} />{/if}<span class="clip">{option.label}</span>
      </span>
    </button>
  {/each}
</div>

<style>
  .choice {
    position: relative;
    display: grid;
    padding: 0 4px;
    margin-top: 5px;
    border-radius: 3px;
    background: var(--seat);
    grid-template-columns: repeat(var(--count), minmax(0, 1fr));
    isolation: isolate;
  }

  .leaf {
    position: absolute;
    top: -5px;
    bottom: 4px;
    left: 4px;
    z-index: -1;
    width: calc((100% - 8px) / var(--count));
    border-top: 5px solid var(--accent);
    border-radius: 2px;
    background: var(--surface-raised);
    box-shadow: 0 1px 2px var(--shadow-near);
    transform: translateX(calc(var(--at) * 100%));
    transition: transform var(--spring-slide);
  }

  button {
    display: grid;
    min-width: 0;
    min-height: 46px;
    padding-bottom: 4px;
    border-radius: 3px;
    font: 500 15px/20px var(--font-ui);
  }

  .words {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    padding: 0 10px;
    gap: 9px;
    transition: transform var(--spring-nudge);
  }

  button:not([aria-checked='true']):hover .words {
    transform: translateY(-2px);
  }

  button:active .words {
    transform: translateY(1px);
  }

  @media (width >= 1240px) {
    .choice {
      max-width: var(--control);
    }

    .words {
      padding: 0 6px;
    }
  }

  .pictured button {
    padding: 6px 6px 4px;
    grid-template-rows: 1fr 40px;
  }

  .disabled {
    color: var(--ink-soft);
    opacity: 0.55;
    pointer-events: none;
  }

  .disabled .leaf {
    border-top-color: var(--ink-soft);
  }
</style>
