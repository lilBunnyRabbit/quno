<script lang="ts" generics="V extends View">
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import { count_ideas } from "$lib/format";
  import { nav } from "$lib/nav.svelte";
  import { VIEW_NAMES, type View } from "$lib/states";
  import Button from "./Button.svelte";
  import ProjectSheet from "./ProjectSheet.svelte";

  interface Props {
    title: string;
    choices: readonly V[];
    /** Shown on the button. Without it the button shows the title. */
    selected?: V;
    /** How many ideas each choice has. */
    count?: (choice: V) => number;
    disabled?: boolean;
    onpick: (choice: V) => void;
  }

  const { title, choices, selected, count, disabled, onpick }: Props = $props();

  let picking = $state(false);
  const options = $derived(
    choices.map((choice) => ({ label: VIEW_NAMES[choice], value: choice, note: count && count_ideas(count(choice)) })),
  );
</script>

<!-- Must not take focus from the text of an open idea: the keyboard and the caret come back when the sheet closes. -->
<Button
  aria-haspopup="dialog"
  aria-label={selected && `${title}: ${VIEW_NAMES[selected]}`}
  {disabled}
  onmousedown={(event) => event.preventDefault()}
  onclick={() => (picking = true)}
>
  {selected ? VIEW_NAMES[selected] : title}
  <CaretDownIcon class="size-4 shrink-0" weight="bold" />
</Button>

{#if picking}
  <ProjectSheet
    {title}
    {options}
    {selected}
    onpick={(choice) => {
      // The second half of a double tap would press what was under the sheet.
      nav.mark_changed();
      onpick(choice as V);
    }}
    onclose={() => (picking = false)}
  />
{/if}
