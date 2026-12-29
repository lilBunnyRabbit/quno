<script lang="ts">
  import type { State } from "$lib/api";
  import { STATE_LOOKS, VIEW_NAMES } from "$lib/states";
  import StateIcon from "./StateIcon.svelte";

  const { state }: { state: State } = $props();
</script>

<!-- Shows a state without a caret or a fill, because it cannot be pressed. -->
<span class="inline-flex items-center gap-2 font-semibold whitespace-nowrap">
  <StateIcon {state} class={STATE_LOOKS[state].ink} />{VIEW_NAMES[state]}
</span>
