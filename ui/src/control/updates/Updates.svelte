<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { UpdateState } from '$lib/contract/UpdateState';
  import { notesOf } from '$lib/notes';
  import { app } from '$lib/state.svelte';
  import { change } from '../change.svelte';
  import Group from '../parts/Group.svelte';
  import Switch from '../parts/Switch.svelte';
  import { agoText } from './words';

  const update = $derived<UpdateState | undefined>(app.update);
  const phase = $derived(update?.phase ?? { name: 'idle' as const });
  const next = $derived('version' in phase ? phase.version : null);
  const notes = $derived(notesOf('notes' in phase ? phase.notes : null));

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
  {#if phase.name !== 'notInstalled' && phase.name !== 'downloading'}
    <div class="acts">
      {#if phase.name === 'available'}
        <button class="act main" onclick={() => app.backend.update('download')}><Icon name="download" size={20} />Download</button>
      {:else if phase.name === 'ready'}
        <button class="act main" onclick={() => app.backend.update('restartAndInstall')}><Icon name="restart" size={20} />Restart and install</button>
      {/if}
      {#if phase.name !== 'ready'}
        <button class="act" aria-disabled={phase.name === 'checking'} onclick={() => phase.name !== 'checking' && app.backend.update('check')}>
          <Icon name="restart" size={20} />{phase.name === 'failed' ? 'Try again' : 'Check now'}
        </button>
      {/if}
    </div>
  {/if}
</section>

{#if notes.length > 0}
  <Group name="What is new">
    <ul>
      {#each notes as note, i (i)}<li>{note}</li>{/each}
    </ul>
  </Group>
{/if}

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

  ul {
    display: grid;
    padding: 12px 0 0 18px;
    gap: 8px;
  }

  li {
    position: relative;
    max-width: 64ch;
  }

  li::before {
    position: absolute;
    top: 9px;
    left: -18px;
    width: 8px;
    height: 3px;
    background: var(--accent);
    content: '';
  }
</style>
