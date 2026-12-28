<script lang="ts">
  import { count_changes } from "$lib/format";
  import { nav } from "$lib/nav.svelte";
  import { sync } from "$lib/sync.svelte";
  import Button from "./Button.svelte";

  const refused = $derived(sync.refused.length);
  const text = $derived(
    sync.login === "out"
      ? "Log in to sync"
      : refused
        ? `${count_changes(refused)} refused`
        : sync.waiting
          ? `${sync.waiting} waiting to sync`
          : "",
  );
</script>

{#if text}
  <!-- Must not take focus from the idea: that would close the phone's keyboard. -->
  <Button
    variant="quiet"
    class={["min-w-0 px-1.5! text-ui!", refused && sync.login !== "out" ? "text-error" : "text-foreground/80"]}
    onclick={() => nav.open({ name: "sync" })}
  >
    <span class="truncate">{text}</span>
  </Button>
{/if}
