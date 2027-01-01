<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { DockSettings } from '$lib/contract/DockSettings';
  import { app } from '$lib/state.svelte';
  import { change } from '../change.svelte';
  import Choice from '../parts/Choice.svelte';
  import Group from '../parts/Group.svelte';
  import Screen from '../parts/Screen.svelte';
  import Switch from '../parts/Switch.svelte';

  const dock = $derived(app.settings!.dock);
  const set = (patch: Partial<DockSettings>) => void change({ type: 'setDock', dock: { ...dock, ...patch } });
</script>

<div>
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
</style>
