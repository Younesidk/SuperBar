<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import { apart, palette } from '$design/palette';
  import type { MusicIntent } from '$lib/contract/MusicIntent';
  import type { MusicState } from '$lib/contract/MusicState';
  import { songTime } from '$lib/playback';
  import { Playhead } from '$lib/playhead.svelte';
  import { Pending } from '$lib/pending.svelte';
  import Slider from '$lib/ui/Slider.svelte';
  import type { IslandProps, MenuEntry } from '../contract';
  import Problem from '../Problem.svelte';
  import Stock from '../Stock.svelte';

  const { dock, data, host }: IslandProps<MusicState, MusicIntent> = $props();

  const song = $derived(data.sessions.find((s) => s.id === data.current) ?? data.sessions[0]!);
  const cover = $derived(song.artwork ? host.image(song.artwork) : null);
  const open = $derived(dock.openId === 'music' && dock.face === 'card');
  const send = (intent: MusicIntent) => void host.send(intent).catch(() => {});

  // ---- where the song is ----
  const playhead = new Playhead();
  const line = $derived(song.timeline && song.timeline.duration > 0 ? song.timeline : null);
  $effect(() => {
    if (!line || !song.playing || host.suspended) return;
    // Closed, only the edge moves: one pixel at a time is as smooth as it gets.
    return playhead.run(line, open ? 1 : Math.max(1, line.duration / 220));
  });
  const sought = new Pending<number>((position) => host.send({ type: 'seek', session: song.id, position }));
  const position = $derived(line ? sought.over(playhead.at(line, song.playing)) : 0);
  const progress = $derived(line ? position / line.duration : 0);

  // One accent may come from the artwork. It goes through the same contrast rules as every other colour,
  // and it must not look like an app that asks for attention.
  const own = $derived(song.colour && apart(song.colour.hue, host.call) > 25 ? palette(song.colour, host.mode) : null);

  const playing = $derived(song.playing ? 'Pause' : 'Play');
  const entries = $derived<MenuEntry[]>([
    { label: `Open ${song.app}`, icon: 'external', act: () => send({ type: 'openApp', session: song.id }) },
  ]);
</script>

{#snippet art(className: string, glyph: number)}
  {#if cover}
    <img class={className} data-part={className} src={cover} alt="" data-morph="art" draggable="false" />
  {:else}
    <span class={[className, 'blank']} data-part={className} data-morph="art"><Icon name="music" size={glyph} /></span>
  {/if}
{/snippet}

{#snippet button(icon: 'previous' | 'next', label: string, can: boolean, size: number, morph?: string)}
  <button
    class="press"
    data-morph={morph}
    data-fade={morph ? undefined : ''}
    aria-label={label}
    aria-disabled={!can}
    onclick={() => can && send({ type: icon, session: song.id })}
  >
    <Icon name={icon} {size} />
  </button>
{/snippet}

<div class="music" style:--accent={own?.['--accent']} style:--accent-ink={own?.['--accent-ink']}>
  <Stock
    {dock}
    {host}
    id="music"
    label="Music, {song.title}{song.artist ? ` by ${song.artist}` : ''}{song.playing ? '' : ', paused'}"
    tone={line ? 'part' : 'plain'}
    value={progress}
    {entries}
  >
    {#snippet row()}
      <div class="row-line rest">
        {@render art('art', 24)}
        <div class="words">
          <p class="name clip" data-morph="title">{song.title}</p>
          {#if song.artist}<p class="soft clip" data-morph="artist">{song.artist}</p>{/if}
        </div>
        <button
          class="press"
          data-morph="play"
          aria-label={playing}
          aria-disabled={!song.canPlayPause}
          onclick={() => song.canPlayPause && send({ type: 'playPause', session: song.id })}
        >
          <Icon name={song.playing ? 'pause' : 'play'} size={20} />
        </button>
        {#if song.canNext}{@render button('next', 'Next track', true, 20, 'next')}{/if}
      </div>
    {/snippet}

    {#snippet card()}
      <div class="sleeve" data-part="sleeve">
        {@render art('cover', 64)}
        {#if line && song.canSeek}
          <div class="seek" data-part="seek" data-fade>
            <Slider
              class="scrub"
              value={progress}
              label="Track position"
              text="{songTime(position)} of {songTime(line.duration)}"
              step={5 / line.duration}
              onchange={(v) => sought.set(v * line.duration)}
            >
              <span class="rail" data-part="rail"><i></i></span>
              <span class="lane"><i data-part="marker"></i></span>
            </Slider>
          </div>
        {/if}
        <div class="side">
          {#if data.sessions.length > 1}
            <div class="sessions" role="radiogroup" aria-label="Player" data-fade>
              {#each data.sessions as session (session.id)}
                <button
                  role="radio"
                  class="clip"
                  aria-checked={session.id === song.id}
                  onclick={() => send({ type: 'select', session: session.id })}>{session.app}</button
                >
              {/each}
            </div>
          {/if}
          <div class="heading">
            <h2 class={['title', { long: song.title.length > 22 }]} data-morph="title">{song.title}</h2>
            {#if song.artist}<p class="artist clip" data-morph="artist">{song.artist}</p>{/if}
            {#if song.album && song.album !== song.title && data.sessions.length === 1}<p class="soft clip" data-fade>{song.album}</p>{/if}
          </div>
          <div class="bottom">
            {#if host.problem}
              <div data-fade><Problem text={host.problem} /></div>
            {:else if line}
              <p class="times" data-part="times" data-fade><span>{songTime(position)}</span><span class="of">{songTime(line.duration)}</span></p>
            {/if}
            <div class="transport">
              {@render button('previous', 'Previous track', song.canPrevious, 24)}
              <button
                class="go"
                data-morph="play"
                aria-label={playing}
                aria-disabled={!song.canPlayPause}
                onclick={() => song.canPlayPause && send({ type: 'playPause', session: song.id })}
              >
                <Icon name={song.playing ? 'pause' : 'play'} size={26} />
              </button>
              {@render button('next', 'Next track', song.canNext, 24, song.canNext ? 'next' : undefined)}
              <button class="app" data-fade aria-label="Open {song.app}" onclick={() => send({ type: 'openApp', session: song.id })}>
                <span class="clip">{song.app}</span><Icon name="external" size={18} />
              </button>
            </div>
          </div>
        </div>
      </div>
    {/snippet}
  </Stock>
</div>

<style>
  .rest {
    padding-right: 14px;
  }

  .art,
  .cover {
    flex: none;
    object-fit: cover;
    border-radius: var(--r);
  }

  .art {
    width: calc(var(--row) - 12px);
    height: calc(var(--row) - 12px);
    margin: 6px 0 6px 6px;
  }

  .cover {
    width: 236px;
    height: 236px;
    margin: 14px 0 14px 14px;
  }

  .blank {
    display: grid;
    background: var(--accent-soft);
    color: var(--ink);
    place-items: center;
  }

  .words {
    max-width: 168px;
    padding: 0 10px 0 14px;
  }

  .sleeve {
    position: relative;
    display: flex;
    width: 592px;
    height: 264px;
  }

  .side {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    padding: 20px 22px 18px 24px;
  }

  .sessions {
    display: flex;
    padding-right: 14px;
    margin: -6px 0 8px -10px;
    gap: 4px;
  }

  .sessions button {
    height: 32px;
    padding: 0 10px;
    border-radius: var(--r-s);
    color: var(--ink-soft);
    font: 500 13px/32px var(--font-ui);
  }

  .sessions button:hover {
    background: var(--surface-raised);
  }

  .sessions [aria-checked='true'] {
    background: var(--seat);
    color: var(--ink);
  }

  .title {
    display: -webkit-box;
    overflow: hidden;
    padding-right: 10px;
    font: 600 32px/36px var(--font-ui);
    letter-spacing: -0.01em;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 1;
    line-clamp: 1;
  }

  .title.long {
    font: 600 21px/26px var(--font-ui);
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .artist {
    padding: 2px 0 3px;
    font: 400 17px/24px var(--font-ui);
  }

  .bottom {
    margin-top: auto;
  }

  .times {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding-bottom: 34px;
    font: 400 30px/32px var(--font-figure);
    letter-spacing: -0.03em;
  }

  .of {
    color: var(--ink-soft);
    font: var(--type-figure);
    letter-spacing: 0;
  }

  .transport {
    display: flex;
    align-items: center;
    margin-left: -8px;
    gap: 4px;
  }

  .transport .press {
    width: 44px;
    height: 44px;
  }

  .go {
    display: grid;
    width: 60px;
    height: 48px;
    border-radius: var(--r);
    background: var(--accent);
    color: var(--accent-ink);
    place-items: center;
    transition: transform var(--spring-nudge);
  }

  .go:hover {
    background: var(--ink);
    color: var(--surface);
  }

  .go:active {
    transform: scale(0.95);
  }

  .app {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    min-width: 0;
    height: 36px;
    padding: 0 8px;
    margin: 0 -8px 0 auto;
    gap: 8px;
    border-radius: var(--r);
    color: var(--ink-soft);
  }

  .app:hover {
    background: var(--seat);
    color: var(--ink);
  }

  /* Between the times and the buttons. */
  .seek {
    position: absolute;
    right: 24px;
    bottom: 68px;
    left: 276px;
  }

  .seek :global(.scrub) {
    height: 32px;
  }

  .rail {
    position: absolute;
    inset: 13px 0;
    overflow: hidden;
    border-radius: 3px;
    background: var(--seat);
  }

  .rail i {
    position: absolute;
    inset: 0;
    background: var(--accent);
    transform: translateX(calc((var(--v) - 1) * 100%));
  }

  .lane {
    position: absolute;
    inset: 0;
    pointer-events: none;
    transform: translateX(calc(var(--v) * 100%));
  }

  .lane i {
    position: absolute;
    bottom: 7px;
    left: -2px;
    width: 4px;
    height: 18px;
    border-radius: 2px;
    background: var(--accent);
    transition: transform var(--spring-nudge);
  }

  .seek:hover .lane i,
  .seek:active .lane i {
    transform: scale(1.5, 1.25);
  }

  /* A small screen or a high scaling: the cover says enough, and the apps need the room. */
  @media (width < 1240px) {
    .rest .words {
      display: none;
    }
  }
</style>
