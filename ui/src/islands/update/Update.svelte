<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { UpdateIntent } from '$lib/contract/UpdateIntent';
  import type { UpdateState } from '$lib/contract/UpdateState';
  import { notesOf } from '$lib/notes';
  import type { IslandProps, MenuEntry } from '../contract';
  import Stock from '../Stock.svelte';

  /** News about SuperBar itself. Nothing is downloaded or installed before a click. */
  const { dock, data, host }: IslandProps<UpdateState, UpdateIntent> = $props();

  const phase = $derived(data.phase);
  const version = $derived('version' in phase ? phase.version : '');
  const notes = $derived(notesOf('notes' in phase ? phase.notes : null).slice(0, 4));
  const send = (intent: UpdateIntent) => void host.send(intent);

  const words = $derived(
    phase.name === 'downloading' ? 'Downloading' : phase.name === 'ready' ? 'Update ready' : 'Update',
  );
  const toNotes = () => host.dock({ type: 'openControlCenter', section: 'updates' });
  const entries: MenuEntry[] = [{ label: 'Updates', icon: 'info', act: toNotes }];
</script>

<Stock
  {dock}
  {host}
  id="update"
  label="{words}, SuperBar {version}"
  tone={phase.name === 'downloading' ? 'part' : 'full'}
  value={phase.name === 'downloading' ? phase.percent / 100 : 1}
  {entries}
>
  {#snippet row()}
    <div class="row-line news">
      <span data-morph="glyph"><Icon name={phase.name === 'ready' ? 'restart' : 'download'} size={20} /></span>
      <span class="name" data-fade>{words}</span>
    </div>
  {/snippet}

  {#snippet card(close)}
    <div class="card-body">
      <div class="head">
        <span data-morph="glyph"><Icon name={phase.name === 'ready' ? 'restart' : 'download'} size={28} /></span>
        <div data-fade>
          <h2>SuperBar {version}</h2>
          <p class="soft">
            {#if phase.name === 'ready'}Restarting takes a few seconds. Your apps stay open.
            {:else if phase.name === 'downloading'}{phase.percent} % downloaded
            {:else}You have {data.currentVersion}{/if}
          </p>
        </div>
      </div>
      {#if notes.length > 0}
        <ul data-fade>
          {#each notes as note, i (i)}<li>{note}</li>{/each}
        </ul>
      {/if}
      <div class="actions" data-fade>
        {#if phase.name === 'available'}
          <button class="solid" onclick={() => send('download')}>Download</button>
        {:else if phase.name === 'ready'}
          <button class="solid" onclick={() => send('restartAndInstall')}>Restart now</button>
        {/if}
        <button class="quiet" onclick={close}>Later</button>
        <button class="quiet" onclick={() => (toNotes(), close())}>Release notes</button>
      </div>
    </div>
  {/snippet}
</Stock>

<style>
  .news {
    padding: 0 26px 0 16px;
    gap: 10px;
  }

  .card-body {
    display: grid;
    width: 396px;
    padding: 22px 24px 20px;
    gap: 14px;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  h2 {
    font: 600 20px/26px var(--font-ui);
  }

  ul {
    display: grid;
    padding-left: 44px;
    gap: 6px;
  }

  li {
    position: relative;
  }

  li::before {
    position: absolute;
    top: 9px;
    left: -14px;
    width: 6px;
    height: 2px;
    background: var(--accent);
    content: '';
  }

  .actions {
    display: flex;
    padding-left: 44px;
    gap: 4px;
  }
</style>
