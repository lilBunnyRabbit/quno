<script lang="ts">
  import { onDestroy } from "svelte";
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import { STATES, type State } from "$lib/api";
  import { nav } from "$lib/nav.svelte";
  import { STATE_LOOKS, VIEW_NAMES } from "$lib/states";
  import StateIcon from "./StateIcon.svelte";

  interface Props {
    /** The button that opens the menu has this as `popovertarget`, and `--` before it as `anchor-name`. */
    id: string;
    selected?: State;
    onpick: (state: State) => void;
  }

  const { id, selected, onpick }: Props = $props();

  let menu: HTMLElement;
  let open = $state(false);

  /** The text of an open idea, when it had the focus. */
  let text: HTMLTextAreaElement | undefined;

  function before_toggle({ newState }: ToggleEvent) {
    if (newState === "open") {
      open = true;
      text = document.activeElement instanceof HTMLTextAreaElement ? document.activeElement : undefined;
      return;
    }
    // The tap that closes the menu, or a second one, must not press what is under it.
    nav.mark_changed();
    const back = text ?? document.querySelector<HTMLElement>(`[popovertarget="${id}"]`);
    back?.focus({ preventScroll: true });
  }

  function toggled({ newState }: ToggleEvent) {
    open = newState === "open";
    // On a phone the focus stays in the text, or its keyboard would close.
    if (open && !(text && matchMedia("(pointer: coarse)").matches)) (menu.querySelector<HTMLElement>("[aria-checked=true]") ?? rows()[0]).focus();
  }

  // The idea can leave the list under an open menu, and a tap on the menu would then open what is below.
  onDestroy(() => {
    if (open) nav.mark_changed();
  });

  const rows = (): HTMLElement[] => [...menu.querySelectorAll("button")];

  function move(event: KeyboardEvent) {
    if (event.key === "Tab") {
      menu.hidePopover();
      return;
    }
    const all = rows();
    const at = all.indexOf(event.target as HTMLElement);
    const next = { ArrowDown: (at + 1) % all.length, ArrowUp: at - 1, Home: 0, End: -1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    all.at(next)?.focus();
  }

  function pick(state: State) {
    menu.hidePopover();
    if (state !== selected) onpick(state);
  }
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div
  bind:this={menu}
  {id}
  popover
  role="menu"
  aria-label="Set state"
  style:position-anchor="--{id}"
  class="state-menu min-w-54 animate-pop-in rounded-xl bg-background-lightest p-1 text-foreground shadow-popover"
  onbeforetoggle={before_toggle}
  ontoggle={toggled}
  onkeydown={move}
  onmousedown={(event) => event.preventDefault()}
>
  {#if open}
    {#each STATES as state (state)}
      <button
        type="button"
        role={selected ? "menuitemradio" : "menuitem"}
        aria-checked={selected && state === selected}
        tabindex="-1"
        class="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-[0.9375rem] font-medium -outline-offset-2 active:bg-foreground/8 aria-checked:bg-background short:min-h-11"
        onclick={() => pick(state)}
      >
        <StateIcon {state} class={STATE_LOOKS[state].ink} />
        <span class="flex-1">{VIEW_NAMES[state]}</span>
        {#if state === selected}<CheckIcon class="size-5 shrink-0" weight="bold" />{/if}
      </button>
    {/each}
  {/if}
</div>
