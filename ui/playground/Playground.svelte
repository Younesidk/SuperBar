<script lang="ts">
  import { FALLBACK_SEED, palette, type Mode } from '$design/palette';
  import type { Theme } from '../src/themes/contract';
  import Desk from './Desk.svelte';
  import { all, load } from './themes';
  import type { Wall } from './walls';

  /**
   * The themes and the sketches side by side, with the real islands and invented data.
   *
   *   playground.html                          every theme at rest
   *   playground.html?black                    as silhouettes
   *   playground.html?sheet=tide               one theme in every state that matters
   *   ...&only=tide,ticket  &mode=light  &hue=48&chroma=0.1  &wall=busy  &width=1600  &trace  &open=music
   */
  const query = new URLSearchParams(location.search);
  const mode = (query.get('mode') ?? 'dark') as Mode;
  /** `hue=none`: a grey wallpaper. */
  const seed = query.get('hue') === 'none' ? FALLBACK_SEED : { hue: Number(query.get('hue') ?? 205), chroma: Number(query.get('chroma') ?? 0.08) };
  document.documentElement.dataset.mode = mode;
  for (const [name, value] of Object.entries(palette(seed, mode))) document.documentElement.style.setProperty(name, value);

  const wall = (query.get('wall') ?? (mode === 'light' ? 'light' : 'dark')) as Wall;
  const width = Number(query.get('width') ?? 1720);
  const black = query.has('black');
  const trace = query.has('trace');
  const sheet = query.get('sheet');
  const only = query.get('only')?.split(',');
  const open = query.get('open') ?? undefined;
  const islands = query.get('islands')?.split(',');
  const chosen = all.filter((entry) => (sheet ? entry.id === sheet : !only || only.includes(entry.id)));

  /** One desk each: what is open, and how much height that takes. */
  const states: readonly { open?: string; height: number; islands?: readonly string[] }[] = [
    { height: 150 },
    { open: 'music', height: 340 },
    { open: 'system', height: 420 },
    { open: 'app 1', height: 400 },
    { open: 'app 5', height: 400 },
    { open: 'battery', height: 340 },
    { open: 'start', height: 340 },
    { open: 'music menu', height: 340 },
    { height: 150, islands: ['system'] },
  ];

  let themes = $state.raw<readonly Theme[]>([]);
  void Promise.all(chosen.map(load)).then((loaded) => (themes = loaded));
</script>

{#each themes as theme (theme.id)}
  {const entry = $derived(chosen.find((e) => e.id === theme.id)!)}
  {#if sheet}
    {#each states as state, i (i)}
      <Desk {theme} label="{entry.name}: {state.open ?? 'at rest'}" {width} height={state.height} {wall} {black} {trace} open={state.open} only={state.islands} />
    {/each}
  {:else}
    <Desk {theme} label={entry.name} {width} height={open ? 400 : 130} {wall} {black} {trace} {open} only={islands} />
  {/if}
{/each}
