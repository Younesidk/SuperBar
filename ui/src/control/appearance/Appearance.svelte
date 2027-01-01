<script lang="ts" module>
  import type { Seed } from '$design/palette';

  /** The user's own colour, kept while they look at the wallpaper's again. */
  let mine: Seed | null = null;
</script>

<script lang="ts">
  import { onDestroy } from 'svelte';
  import { entryOf } from '../../themes';
  import { look } from '../look.svelte';
  import Bar from '../parts/Bar.svelte';
  import Choice from '../parts/Choice.svelte';
  import Group from '../parts/Group.svelte';
  import { accentOf, chromaStrip, hueName, hueStrip, MOST_CHROMA } from './colours';
  import { IdleQueue } from './idle';
  import Stage from './Stage.svelte';
  import Swatches from './Swatches.svelte';
  import ThemeOptions from './ThemeOptions.svelte';
  import Themes from './Themes.svelte';

  /** The page is there first. The docks on it are drawn afterwards, one by one. */
  const queue = new IdleQueue();
  onDestroy(() => queue.stop());

  const appearance = $derived(look.appearance);
  const entry = $derived(entryOf(appearance.theme));
  const mode = $derived(look.now?.mode ?? 'dark');
  const seed = $derived(look.now?.seed ?? look.wallpaper);
  const held = $derived(accentOf(seed, mode));
  const strong = $derived(Math.min(MOST_CHROMA, seed.chroma));

  function wear(next: Seed) {
    mine = { hue: Math.round(next.hue), chroma: Number(next.chroma.toFixed(3)) };
    look.set({ colour: { source: 'manual', ...mine } });
  }

  function source(value: 'wallpaper' | 'manual') {
    if (value === 'wallpaper') look.set({ colour: { source: 'wallpaper' } });
    // The first own colour is the wallpaper's: nothing jumps, and the sliders start where the eye already is.
    else wear(mine ?? { hue: seed.hue, chroma: strong });
  }
</script>

<div class="appearance">
  <div>
    <Themes {queue} />
    <ThemeOptions {entry} />
  </div>

  <div class={['see', { told: entry.fixedSize }]}>
    <div class="stage"><Stage size={appearance.size} {queue} /></div>

    <Group name="Light or dark">
      <Choice
        label="Light or dark"
        value={appearance.mode}
        options={[
          { value: 'light', label: 'Light', icon: 'sun' },
          { value: 'dark', label: 'Dark', icon: 'moon' },
          { value: 'system', label: 'Match Windows', icon: 'monitor' },
        ]}
        onchange={(mode) => look.set({ mode })}
      />
    </Group>

    <Group name="Size" note={entry.fixedSize}>
      <Choice
        label="Size"
        value={entry.fixedSize ? 'medium' : appearance.size}
        disabled={Boolean(entry.fixedSize)}
        options={[
          { value: 'small', label: 'Small' },
          { value: 'medium', label: 'Medium' },
          { value: 'large', label: 'Large' },
        ]}
        onchange={(size) => look.set({ size })}
      />
    </Group>

    <Group name="Colour">
      <Choice
        label="Colour"
        value={appearance.colour.source}
        options={[
          { value: 'wallpaper', label: 'From the wallpaper' },
          { value: 'manual', label: 'My own' },
        ]}
        onchange={source}
      />
      {#if appearance.colour.source === 'manual'}
        <div class="own">
          <Swatches {seed} {mode} onchange={wear} />
          <Bar
            label="Hue"
            text={hueName(seed.hue)}
            value={seed.hue / 360}
            step={1 / 72}
            chips={hueStrip(seed.chroma, mode)}
            {held}
            onchange={(v) => wear({ hue: Math.min(359, v * 360), chroma: strong })}
          />
          <Bar
            label="Strength"
            text="{Math.round((strong / MOST_CHROMA) * 100)} %"
            value={strong / MOST_CHROMA}
            step={1 / 20}
            chips={chromaStrip(seed.hue, mode)}
            {held}
            onchange={(v) => wear({ hue: seed.hue, chroma: v * MOST_CHROMA })}
          />
        </div>
      {/if}
    </Group>
  </div>
</div>

<style>
  /* Stays in sight while the colours below are pulled, also in a low window. */
  .stage {
    position: sticky;
    top: 0;
    z-index: 2;
    padding: 6px 0 20px;
    margin: 22px 0 0;
    background: var(--surface);
  }

  .own {
    display: grid;
    gap: 4px;
  }

  /* All themes on one side, and on the other the dock with everything that colours it. */
  @media (width >= 1240px) {
    .appearance {
      display: grid;
      align-items: start;
      gap: var(--gutter);
      grid-template-columns: var(--halves);
    }

    /* As high as the page, or else the dock in it could not stay while the themes go by. */
    .see {
      align-self: stretch;
    }

    /* The note about the size needs some room of its own. */
    .told {
      --least: 124px;
      --below: 494px;
    }

    .stage {
      /* What the three choices and an own colour need below it is always there. */
      --stage: clamp(var(--least, 168px), calc(var(--room) - var(--below, 450px)), 760px);

      padding: 0 0 26px;
      margin: 0;
    }
  }

  /* High enough for all of it: then all of it stays. */
  @media (width >= 1240px) and (height >= 680px) {
    .see {
      position: sticky;
      top: 0;
      align-self: start;
    }

    .stage {
      position: static;
    }
  }
</style>
