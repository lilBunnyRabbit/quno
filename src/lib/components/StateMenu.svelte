<script lang="ts">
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

  /** On an open idea the focus stays in the text, so the phone's keyboard stays too. */
  const is_typing = (): boolean => document.activeElement instanceof HTMLTextAreaElement;

  function before_toggle({ newState }: ToggleEvent) {
    if (newState === "open") {
      open = true;
      return;
    }
    // The tap that closes the menu, or a second one, must not press what is under it.
    nav.mark_changed();
    if (!is_typing()) document.querySelector<HTMLElement>(`[popovertarget="${id}"]`)?.focus({ preventScroll: true });
  }

  function toggled({ newState }: ToggleEvent) {
    open = newState === "open";
    if (open && !is_typing()) (menu.querySelector<HTMLElement>("[aria-checked=true]") ?? rows()[0]).focus();
  }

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
