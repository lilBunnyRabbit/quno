<script lang="ts">
  import { update } from "$lib/update.svelte";
  import Button from "./Button.svelte";
</script>

{#if update.offered}
  <Button variant="quiet" class="shrink-0 px-1.5! text-ui! text-primary" onclick={() => update.ask()}>Update</Button>
{/if}
