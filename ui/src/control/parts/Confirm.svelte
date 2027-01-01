<script lang="ts">
  import { tick } from 'svelte';
  import Icon from '$design/Icon.svelte';
  import type { IconName } from '$design/icons';

  /** A button that asks once more in its own place. The question says what is lost and what stays. */
  interface Props {
    label: string;
    icon: IconName;
    question: string;
    /** What the second button does, as a verb. */
    yes: string;
    danger?: boolean;
    onconfirm: () => void;
  }

  const { label, icon, question, yes, danger = false, onconfirm }: Props = $props();
  const id = $props.id();

  let asking = $state(false);
  let first = $state<HTMLButtonElement>();
  let no = $state<HTMLButtonElement>();

  async function ask() {
    asking = true;
    await tick();
    // Enter pressed twice by accident must not be a yes.
    no?.focus();
  }

  async function leave(sure: boolean) {
    asking = false;
    if (sure) onconfirm();
    await tick();
    first?.focus();
  }
</script>

{#if asking}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -- Esc answers "no" from anywhere in it -->
  <div class="ask" role="group" aria-labelledby={id} onkeydown={(event) => event.key === 'Escape' && void leave(false)}>
    <p {id}>{question}</p>
    <div class="acts">
      <button class={['act', danger ? 'danger' : 'main']} onclick={() => void leave(true)}>{yes}</button>
      <button class="act plain" bind:this={no} onclick={() => void leave(false)}>Cancel</button>
    </div>
  </div>
{:else}
  <button class="act" bind:this={first} onclick={() => void ask()}><Icon name={icon} size={20} />{label}</button>
{/if}

<style>
  .ask {
    display: grid;
    width: 100%;
    padding: 16px;
    border-radius: 3px;
    background: var(--seat);
    gap: 14px;
  }

  p {
    max-width: 52ch;
  }

  @media (width >= 1240px) {
    p {
      max-width: 46ch;
    }
  }

  .act {
    justify-self: start;
  }

  .plain:hover {
    background: var(--surface);
  }
</style>
