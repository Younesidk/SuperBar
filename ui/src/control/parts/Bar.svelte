<script lang="ts">
  import Slider from '$lib/ui/Slider.svelte';

  /** A strip of paper chips to pull a tab along. The chips show what each place gives. */
  interface Props {
    label: string;
    /** What a screen reader says for the value. */
    text: string;
    /** 0 to 1. */
    value: number;
    step: number;
    chips: readonly string[];
    /** The colour under the tab. */
    held: string;
    onchange: (value: number) => void;
  }

  const { label, text, value, step, chips, held, onchange }: Props = $props();
</script>

<div class="bar" style:--held={held}>
  <Slider class="pull" {label} {text} {value} {step} {onchange}>
    <span class="strip">{#each chips as colour, i (i)}<i style:background={colour}></i>{/each}</span>
    <span class="rail"><b></b></span>
  </Slider>
</div>

<style>
  .bar :global(.pull) {
    height: 48px;
    padding: 4px 0;
    border-radius: 3px;
  }

  .strip {
    display: flex;
    height: 100%;
    gap: 2px;
  }

  .strip i {
    flex: 1;
    border-radius: 1px;
  }

  .strip i:first-child {
    border-radius: 3px 1px 1px 3px;
  }

  .strip i:last-child {
    border-radius: 1px 3px 3px 1px;
  }

  .rail {
    position: absolute;
    inset: 0 12px;
    transform: translateX(calc(var(--v) * 100%));
    pointer-events: none;
  }

  .rail b {
    position: absolute;
    inset: 0 auto 0 -14px;
    width: 28px;
    border: 5px solid var(--surface-raised);
    border-radius: 4px;
    background: var(--held);
    box-shadow: 0 1px 2px var(--shadow-near), 0 4px 9px -1px var(--shadow);
    transition: transform var(--spring-nudge);
  }

  .bar:hover .rail b {
    transform: scaleY(1.06);
  }
</style>
