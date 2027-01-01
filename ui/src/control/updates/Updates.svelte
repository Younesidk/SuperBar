<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { UpdateState } from '$lib/contract/UpdateState';
  import { chaptersOf, type Chapter } from '$lib/notes';
  import { app } from '$lib/state.svelte';
  import { change } from '../change.svelte';
  import Group from '../parts/Group.svelte';
  import Switch from '../parts/Switch.svelte';
  import { notesFor } from './history';
  import Notes from './Notes.svelte';
  import { agoText } from './words';

  const update = $derived<UpdateState | undefined>(app.update);
  const phase = $derived(update?.phase ?? { name: 'idle' as const });
  const next = $derived('version' in phase ? phase.version : null);
  const news = $derived(chaptersOf('notes' in phase ? phase.notes : null));

  /** What came with this version. Only a large window has room for it. */
  let own = $state.raw<readonly Chapter[]>([]);
  const version = $derived(update?.currentVersion);
  $effect(() => {
    const asked = version;
    if (asked) void notesFor(asked).then((text) => asked === version && (own = chaptersOf(text)));
  });

  /** Looked at when the page or the window comes into view. Nothing ticks for one line of text. */
  let now = $state(Date.now());
  const checked = $derived(update?.lastChecked == null ? null : `Last checked ${agoText(update.lastChecked, Math.max(now, update.lastChecked))}`);

  const title = $derived.by(() => {
    switch (phase.name) {
      case 'notInstalled': return 'Updates are off for this copy';
      case 'idle': return 'SuperBar can look for updates';
      case 'checking': return 'Looking for updates';
      case 'upToDate': return 'You have the newest version';
      case 'available': return 'A new version is here';
      case 'downloading': return 'Downloading the new version';
      case 'ready': return 'Ready to install';
      case 'failed': return 'That did not work';
    }
  });

  const line = $derived.by(() => {
    switch (phase.name) {
      case 'notInstalled': return 'Only the installed version updates itself.';
      case 'ready': return 'Restarting takes a few seconds. Your apps stay open.';
      case 'failed': return phase.message;
      default: return checked;
    }
  });

  const share = $derived(phase.name === 'ready' ? 1 : phase.name === 'downloading' ? phase.percent / 100 : 0);
</script>

<svelte:window onfocus={() => (now = Date.now())} />

<div class="updates">
  <section class="news">
    <div class="versions">
      <p class="leaf"><b>{update?.currentVersion ?? '–'}</b><span>On this PC</span></p>
      {#if next}
        <p class="leaf next" style:--share={share}>
          <i></i>
          <b>{next}</b><span>{phase.name === 'downloading' ? `${phase.percent} % downloaded` : phase.name === 'ready' ? 'Downloaded' : 'New'}</span>
        </p>
      {/if}
    </div>
    <div class="words" role="status">
      <h2>{title}</h2>
      {#if phase.name === 'failed'}<p class="failed"><Icon name="warning" size={20} />{line}</p>
      {:else if line}<p class="note">{line}</p>{/if}
    </div>
    {#if phase.name !== 'notInstalled'}
      <div class={['acts', { busy: phase.name === 'downloading' }]}>
        {#if phase.name === 'available'}
          <button class="act main" onclick={() => app.backend.update('download')}><Icon name="download" size={20} />Download</button>
        {:else if phase.name === 'ready'}
          <button class="act main" onclick={() => app.backend.update('restartAndInstall')}><Icon name="restart" size={20} />Restart and install</button>
        {/if}
        {#if phase.name === 'downloading'}
          <button class="act" aria-disabled="true"><Icon name="download" size={20} />Download</button>
        {:else if phase.name !== 'ready'}
          <button class="act" aria-disabled={phase.name === 'checking'} onclick={() => phase.name !== 'checking' && app.backend.update('check')}>
            <Icon name="restart" size={20} />{phase.name === 'failed' ? 'Try again' : 'Check now'}
          </button>
        {/if}
      </div>
    {/if}
  </section>

  <div class={['sheet leaflet', { fresh: next !== null, empty: news.length + own.length === 0 }]}>
    {#if news.length > 0}
      <Group name="What is new"><Notes chapters={news} /></Group>
    {:else if next}
      <p class="none">There are no notes for {next}.</p>
    {/if}
    {#if own.length > 0}
      <div class="own"><Group name="What came with {version}"><Notes chapters={own} /></Group></div>
    {/if}
  </div>

  {#if phase.name !== 'notInstalled'}
    <Group name="Checking">
      <Switch
        icon="restart"
        label="Check for updates automatically"
        note="It only tells you. Nothing is downloaded or installed before you click."
        on={app.settings!.updates.checkAutomatically}
        onchange={(checkAutomatically) => void change({ type: 'setUpdates', updates: { checkAutomatically } })}
      />
    </Group>
  {/if}
</div>

<style>
  .news {
    display: grid;
    margin-bottom: 32px;
    gap: 20px;
  }

  .versions {
    display: flex;
    gap: 14px;
    padding-top: 5px;
  }

  .leaf {
    position: relative;
    display: grid;
    min-width: 208px;
    padding: 16px 24px 14px 18px;
    border-radius: 3px;
    background: var(--seat);
    isolation: isolate;
  }

  .leaf b {
    font: 700 44px/48px var(--font-figure);
    letter-spacing: -0.05em;
  }

  .leaf span {
    font: 400 13px/18px var(--font-ui);
  }

  .next {
    border-radius: 3px 16px 3px 3px;
    background: var(--surface-raised);
    corner-top-right-shape: bevel;
  }

  .next::before {
    position: absolute;
    inset: -5px 0 4px;
    z-index: -2;
    border-radius: inherit;
    background: var(--accent);
    corner-shape: inherit;
    content: '';
  }

  .next::after {
    position: absolute;
    inset: 0;
    z-index: -2;
    border-radius: inherit;
    background: var(--surface-raised);
    corner-shape: inherit;
    content: '';
  }

  /* The download fills it, like every amount in SuperBar. */
  .next i {
    position: absolute;
    inset: 0;
    z-index: -1;
    overflow: hidden;
    border-radius: inherit;
    corner-shape: inherit;
  }

  .next i::before {
    position: absolute;
    inset: 0;
    background: var(--seat-active);
    content: '';
    transform: translateX(calc((var(--share) - 1) * 100%));
    transition: transform var(--spring-slide);
  }

  h2 {
    font: 600 26px/32px var(--font-ui);
    letter-spacing: -0.01em;
  }

  .failed {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .failed :global(svg) {
    color: var(--warn);
  }

  .words {
    display: grid;
    gap: 4px;
  }

  .own,
  .none,
  .busy {
    display: none;
  }

  .fresh:has(:global(.group)) + :global(.group) {
    margin-top: 24px;
  }

  /* What can be done on one side. On the other a sheet of paper with what it is about. */
  @media (width >= 1240px) {
    .updates {
      display: grid;
      align-items: start;
      gap: 40px var(--gutter);
      grid-template-columns: clamp(440px, 29vw, 560px) minmax(0, 1fr);
      grid-template-rows: auto 1fr;
    }

    .news {
      margin: 0;
      gap: 26px;
    }

    .leaf {
      padding: 20px 30px 18px 22px;
    }

    .leaf b {
      font-size: clamp(44px, 3.3vw, 68px);
      line-height: 1.1;
    }

    .updates :global(.group) {
      margin: 0;
      grid-template-columns: minmax(0, 1fr);
    }

    .sheet {
      --leaflet: var(--surface-raised);
      --edge: var(--accent-soft);

      position: relative;
      display: grid;
      min-height: calc(var(--room) - 43px);
      padding: 18px 44px 40px 32px;
      margin-top: 5px;
      border-radius: 3px 20px 3px 3px;
      align-content: start;
      corner-top-right-shape: bevel;
      gap: 32px;
      grid-row: 1 / span 2;
      grid-column: 2;
    }

    .sheet :global(.body) {
      max-width: none;
    }

    .fresh {
      --edge: var(--accent);
    }

    .empty {
      display: none;
    }

    .own,
    .none {
      display: block;
    }

    /* While it downloads there is nothing to press, and nothing below moves up because of that. */
    .busy {
      display: flex;
    }

    .fresh > .own {
      padding-top: 20px;
      border-top: 1px solid var(--line);
    }
  }
</style>
