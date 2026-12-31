<script lang="ts">
  import { palette, type Mode, type Seed } from '$design/palette';
  import { presets, samePlace } from './colours';

  interface Props {
    seed: Seed;
    mode: Mode;
    onchange: (seed: Seed) => void;
  }

  const { seed, mode, onchange }: Props = $props();

  const cards = $derived(presets.map((preset) => ({ ...preset, colours: palette(preset.seed, mode) })));
  const at = $derived(presets.findIndex((preset) => samePlace(preset.seed, seed)));
  let row: HTMLElement;

  function key(event: KeyboardEvent) {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const all = [...row.querySelectorAll('button')];
    const to = (all.indexOf(document.activeElement as HTMLButtonElement) + by + all.length) % all.length;
    all[to]!.focus();
    onchange(presets[to]!.seed);
  }
</script>

<div class="swatches" role="radiogroup" aria-label="Good colours to start from" tabindex="-1" bind:this={row} onkeydown={key}>
  {#each cards as card, i (card.name)}
    <button role="radio" aria-checked={i === at} tabindex={i === Math.max(0, at) ? 0 : -1} onclick={() => onchange(card.seed)}>
      <!-- A small island in that colour: its edge, its sheet, a filled seat. -->
      <span class="card" style:background={card.colours['--surface']} style:--edge={card.colours['--accent']}>
        <i style:background={card.colours['--seat-active']}></i>
      </span>
      <span class="clip">{card.name}</span>
    </button>
  {/each}
</div>

<style>
  .swatches {
    display: grid;
    gap: 6px;
    grid-template-columns: repeat(7, minmax(0, 1fr));
  }

  button {
    display: grid;
    padding: 10px 6px 5px;
    border-radius: 3px;
    font: 400 13px/17px var(--font-ui);
    gap: 5px;
    text-align: center;
  }

  button[aria-checked='true'] {
    background: var(--seat-active);
  }

  .card {
    position: relative;
    display: block;
    height: 30px;
    padding: 5px;
    border-radius: 2px 10px 2px 2px;
    corner-top-right-shape: bevel;
    transition: transform var(--spring-nudge);
  }

  .card::before {
    position: absolute;
    inset: -5px 0 4px;
    z-index: -1;
    border-radius: inherit;
    background: var(--edge);
    corner-shape: inherit;
    content: '';
  }

  button {
    isolation: isolate;
  }

  .card i {
    display: block;
    width: 20px;
    height: 20px;
    border-radius: 2px;
  }

  button:hover .card {
    transform: translateY(-2px);
  }

  button:active .card {
    transform: translateY(1px);
  }
</style>
