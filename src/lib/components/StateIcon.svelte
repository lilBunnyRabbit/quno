<script lang="ts">
  import type { State } from "$lib/api";
  import { STATE_LOOKS } from "$lib/states";

  const { state, class: extra }: { state: State; class?: string } = $props();

  const { icon: Icon, weight } = $derived(STATE_LOOKS[state]);
</script>

<Icon class={["size-5 shrink-0", extra]} {weight} aria-hidden="true" />
