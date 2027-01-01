<script lang="ts">
  import type { Snippet } from 'svelte';

  /** A desktop cut out of paper for things to stand on. The colours come from the real wallpaper. */
  const { children }: { children?: Snippet } = $props();
</script>

<div class="desk">
  <svg viewBox="0 0 800 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <circle cx="702" cy="88" r="26" />
    <path class="far" d="M0 104C90 72 160 66 250 92s170 34 262 6 190-34 288-2v104H0z" />
    <path class="mid" d="M0 140c70-6 128-34 214-30s150 42 250 40 210-52 336-34v84H0z" />
    <path class="near" d="M0 178c110-22 190-20 300-6s230 14 320-6 130-14 180-8v42H0z" />
  </svg>
  {@render children?.()}
</div>

<style>
  .desk {
    position: relative;
    overflow: hidden;
    border-radius: 3px;
    background: var(--sky);
  }

  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  circle {
    fill: var(--sun);
  }

  .far {
    fill: var(--hill-far);
  }

  .mid {
    fill: var(--hill-mid);
  }

  .near {
    fill: var(--hill-near);
  }
</style>
