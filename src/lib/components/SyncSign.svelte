<script lang="ts">
  import { nav } from "$lib/nav.svelte";
  import { sync } from "$lib/sync.svelte";
  import Button from "./Button.svelte";
  import UpdateSign from "./UpdateSign.svelte";

  const refused = $derived(sync.refused.length);
  const text = $derived(
    sync.login === "out"
      ? "Log in to sync"
      : refused
        ? `${refused} refused`
        : sync.waiting
          ? `${sync.waiting} waiting`
          : "",
  );
</script>

{#if text}
  <Button
    data-sign
    variant="quiet"
    class={["min-w-0 px-1.5! text-ui!", refused && sync.login !== "out" ? "text-error" : "text-foreground/80"]}
    onclick={() => nav.open({ name: "sync" })}
  >
    <span class="truncate">{text}</span>
  </Button>
{:else}
  <!-- There is room for one sign, and this one can wait. -->
  <UpdateSign />
{/if}
