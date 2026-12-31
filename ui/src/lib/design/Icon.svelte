<script lang="ts">
  import { icons, type Glyph, type IconName } from './icons';

  interface Props {
    name: IconName;
    /** Rendered size in px. The stroke stays 1.5 px on screen at every size up to 24. */
    size?: number;
    /** Fill of the battery, 0 to 1. */
    level?: number;
    /** Only when the icon stands alone. Leave it out when text says the same. */
    label?: string;
  }

  const { name, size = 20, level, label }: Props = $props();

  const glyph = $derived<Glyph>(icons[name]);
  const stroke = $derived(Math.max(1.5, 36 / size));
  const charge = $derived(name === 'battery' && level !== undefined ? Math.max(1.4, 11.3 * Math.min(1, Math.max(0, level))) : 0);
</script>

<svg
  viewBox="0 0 24 24"
  width={size}
  height={size}
  fill="none"
  stroke="currentColor"
  stroke-width={stroke}
  stroke-linecap="round"
  stroke-linejoin="round"
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
>
  {#each glyph as shape (shape.d)}
    {#if shape.solid}
      <path class={{ dim: shape.dim }} d={shape.d} fill={shape.ink ? 'var(--ink)' : 'currentColor'} stroke="none" />
    {:else}
      <path class={{ dim: shape.dim }} d={shape.d} />
    {/if}
  {/each}
  {#if charge}
    <rect x="5.1" y="9.6" width={charge} height="4.8" rx="1.1" fill="currentColor" stroke="none" />
  {/if}
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }

  .dim {
    opacity: 0.3;
  }
</style>
