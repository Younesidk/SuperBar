<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { DockSettings } from '$lib/contract/DockSettings';
  import { app } from '$lib/state.svelte';
  import { change } from '../change.svelte';
  import Choice from '../parts/Choice.svelte';
  import DockPicture from '../parts/DockPicture.svelte';
  import Group from '../parts/Group.svelte';
  import { enabled, MyDock } from '../parts/mydock.svelte';
  import Screen from '../parts/Screen.svelte';
  import Switch from '../parts/Switch.svelte';

  const dock = $derived(app.settings!.dock);
  const set = (patch: Partial<DockSettings>) => void change({ type: 'setDock', dock: { ...dock, ...patch } });

  /** Where the window is wide enough, all of it is seen on the user's own dock. */
  const mine = new MyDock(enabled);
</script>

<div class="dock">
  <div class="whole"><DockPicture {mine} habits /></div>

  <Group name="Arrangement">
    <Choice
      label="Arrangement"
      value={dock.arrangement}
      options={[
        { value: 'centre', label: 'Together in the middle' },
        { value: 'spread', label: 'Spread out' },
      ]}
      onchange={(arrangement) => set({ arrangement })}
    >
      {#snippet picture(arrangement)}<Screen {arrangement} />{/snippet}
    </Choice>
  </Group>

  <Group name="Behaviour">
    <div class="pair">
      <Switch
        icon="window"
        label="Hide the Windows taskbar"
        note="It comes back when SuperBar quits."
        on={dock.hideTaskbar}
        onchange={(hideTaskbar) => set({ hideTaskbar })}
      />
      <Switch
        icon="eye-off"
        label="Hide the dock when idle"
        note="Touch the bottom edge to call it."
        on={dock.autoHide}
        onchange={(autoHide) => set({ autoHide })}
      />
      <Switch icon="power" label="Start with Windows" on={dock.startWithWindows} onchange={(startWithWindows) => set({ startWithWindows })} />
      <Switch
        icon="keyboard"
        label="Keyboard shortcut to the dock"
        note="Ctrl + Alt + D"
        on={dock.keyboardShortcut}
        onchange={(keyboardShortcut) => set({ keyboardShortcut })}
      />
      <Switch
        icon="apps"
        label="Open apps with Windows + number"
        note={dock.hideTaskbar ? 'Add Shift for a new window.' : 'Works while the Windows taskbar is hidden.'}
        on={dock.numberKeys}
        onchange={(numberKeys) => set({ numberKeys })}
      />
    </div>
  </Group>

  <Group name="Windows taskbar">
    <div class="acts">
      <button class="act" aria-disabled={!app.dock?.replacesTaskbar} onclick={() => app.dock?.replacesTaskbar && app.backend.dock({ type: 'peekTaskbar' })}>
        <Icon name="window" size={20} />Show it for a moment
      </button>
      {#if !app.dock?.replacesTaskbar}<p class="note">{dock.hideTaskbar ? 'It is on the screen now and hides again by itself.' : 'It is always on the screen.'}</p>{/if}
    </div>
  </Group>
</div>

<style>
  .pair {
    display: grid;
    gap: 14px 24px;
    grid-template-columns: 1fr 1fr;
  }

  /* The dock as wide as on the screen, and under it what changes it. */
  @media (width >= 1240px) {
    .dock {
      display: grid;
      align-items: start;
      gap: 26px var(--gutter);
      grid-template-columns: var(--halves);
      grid-template-rows: auto auto 1fr;
    }

    .whole {
      --picture: clamp(160px, calc(var(--room) - 446px), 860px);

      grid-column: 1 / -1;
    }

    .dock > :global(.group) {
      margin: 0;
      grid-column: 2;
      grid-template-columns: minmax(0, 1fr);
    }

    .dock :global(.group .body) {
      max-width: none;
    }

    .pair {
      grid-template-columns: repeat(auto-fill, minmax(max(270px, 30%), 1fr));
    }

    .dock > :global(.group:nth-child(2)) {
      grid-column: 1;
      grid-row: 2 / span 2;
    }
  }
</style>
