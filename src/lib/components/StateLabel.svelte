<script lang="ts">
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import type { State } from "$lib/api";
  import { STATE_LOOKS, VIEW_NAMES } from "$lib/states";
  import StateIcon from "./StateIcon.svelte";
  import StateMenu from "./StateMenu.svelte";

  interface Props {
    state: State;
    onpick: (state: State) => void;
  }

  const { state, onpick }: Props = $props();

  const id = $props.id();
</script>

<!-- Must not take the focus from the text of an open idea, or the phone's keyboard would close. -->
<button
  type="button"
  popovertarget={id}
  style:anchor-name="--{id}"
  aria-haspopup="menu"
  aria-label="State: {VIEW_NAMES[state]}"
  class="group flex min-h-11 shrink-0 items-center rounded-full"
  onmousedown={(event) => event.preventDefault()}
>
  <span
    class={[
      "flex h-8 items-center gap-1.75 rounded-full pr-2.5 pl-2 text-sm font-semibold whitespace-nowrap transition-opacity group-active:opacity-70",
      STATE_LOOKS[state].fill,
    ]}
  >
    <StateIcon {state} />{VIEW_NAMES[state]}<CaretDownIcon class="size-3.5 shrink-0" weight="bold" />
  </span>
</button>
<StateMenu {id} selected={state} {onpick} />
