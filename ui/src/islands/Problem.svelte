<script lang="ts">
  import Icon from '$design/Icon.svelte';

  const { text }: { text: string | null } = $props();
</script>

{#if text}
  <p class="problem" role="status"><Icon name="warning" size={20} />{text}</p>
{/if}
