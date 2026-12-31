<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import { app } from '$lib/state.svelte';
  import { change, sentence } from '../change.svelte';
  import Confirm from '../parts/Confirm.svelte';
  import Group from '../parts/Group.svelte';

  /** The answer stands where the question was. */
  let said = $state<{ text: string; failed: boolean } | null>(null);

  async function bring() {
    said = null;
    try {
      await app.backend.settings({ type: 'importLegacy' });
      said = { text: 'Your settings from 0.1 are here.', failed: false };
    } catch (error) {
      said = { text: sentence(error), failed: true };
    }
  }

  async function reset() {
    await change({ type: 'reset' });
    said = { text: 'Everything is as it was on the first day.', failed: false };
  }
</script>

<header>
  <span class="mark"><Icon name="start" size={64} /></span>
  <div>
    <h2>SuperBar <b>{app.update?.currentVersion ?? ''}</b></h2>
    <p>A dock that takes its colour from your wallpaper and stays out of your way.</p>
  </div>
</header>

<Group name="Settings">
  <div class="acts">
    <Confirm
      icon="download"
      label="Import from SuperBar 0.1"
      question="This replaces your current settings with the ones from SuperBar 0.1. The old ones stay where they are."
      yes="Replace and import"
      onconfirm={() => void bring()}
    />
    <Confirm
      icon="restart"
      label="Reset all settings"
      question="Every setting goes back to how it was on the first day. Your pinned apps stay."
      yes="Reset"
      danger
      onconfirm={() => void reset()}
    />
  </div>
  <div role="status">
    {#if said}<p class="said"><Icon name={said.failed ? 'warning' : 'check'} size={20} />{said.text}</p>{/if}
  </div>
</Group>

<Group name="Folders">
  <div class="acts">
    <button class="act" onclick={() => void change({ type: 'openDataFolder' })}><Icon name="folder" size={20} />Open settings folder</button>
    <button class="act" onclick={() => void change({ type: 'openLogFolder' })}><Icon name="folder" size={20} />Open log folder</button>
  </div>
</Group>

<Group name="Quit">
  <div class="acts">
    <button class="act" onclick={() => app.backend.dock({ type: 'quit' })}><Icon name="power" size={20} />Quit SuperBar</button>
  </div>
  <p>The Windows taskbar comes back by itself. Should it ever stay away, press Windows + R and run this:</p>
  <code>"%LocalAppData%\SuperBar\current\SuperBar.exe" <span>--restore-taskbar</span></code>
</Group>

<Group name="Fonts">
  <p class="text">Outfit under the SIL Open Font License. Hack under the MIT and Bitstream Vera licences.</p>
</Group>

<style>
  header {
    display: flex;
    align-items: center;
    padding: 12px 0 36px;
    gap: 24px;
  }

  .mark {
    color: var(--accent);
  }

  h2 {
    font: 600 34px/40px var(--font-ui);
    letter-spacing: -0.02em;
  }

  h2 b {
    margin-left: 6px;
    font: 700 28px/40px var(--font-figure);
    letter-spacing: -0.05em;
  }

  header p {
    margin-top: 2px;
    color: var(--ink-soft);
    font: 400 15px/22px var(--font-ui);
  }

  .text {
    padding-top: 13px;
  }

  code {
    justify-self: start;
    padding: 11px 16px;
    border-radius: 3px;
    background: var(--seat);
    font: 400 15px/20px var(--font-figure);
    user-select: text;
    cursor: text;
  }
  /* Never broken in two: "--" at the end of a line is lost when someone copies it by eye. */
  code span {
    white-space: nowrap;
  }

  .said {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .said :global(svg) {
    color: var(--accent);
  }
</style>
