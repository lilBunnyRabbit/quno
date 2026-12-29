<script lang="ts">
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import type { State } from "$lib/api";
  import type { Idea } from "$lib/db";
  import { when } from "$lib/format";
  import StateBadge from "./StateBadge.svelte";
  import StateLabel from "./StateLabel.svelte";

  type Props = { idea: Idea; onclick: () => void } & (
    | { /** The whole card is then a checkbox. */ checked: boolean; onstate?: never }
    | { checked?: never; onstate: (state: State) => void }
  );

  const { idea, checked, onclick, onstate }: Props = $props();
</script>

{#snippet note()}
  {#if idea.note}
    <span class="mt-2 line-clamp-2 text-ui wrap-anywhere text-foreground/80">Note: {idea.note}</span>
  {/if}
{/snippet}

{#snippet project()}
  <span class={["min-w-0 wrap-anywhere", idea.project && "font-semibold text-primary"]}>{idea.project || "No project"}</span>
{/snippet}

{#if onstate}
  <!-- The text is the button for the keyboard and screen readers. Its click arrives here too. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <li
    class="cursor-pointer rounded-xl bg-background-light px-4 pt-1.5 pb-4 transition-opacity active:not-has-[[data-state]:active]:opacity-70"
    {onclick}
  >
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="flex items-center justify-between gap-3">
      <div data-state onclick={(event) => event.stopPropagation()}>
        <StateLabel state={idea.state} onpick={onstate} />
      </div>
      <span class="text-right text-ui text-foreground/80">{when(idea.created)}</span>
    </div>
    <button type="button" class="block w-full rounded-sm text-left text-pretty wrap-anywhere whitespace-pre-wrap">{idea.text}</button>
    {@render note()}
    <div class="mt-2 text-ui text-foreground/80">{@render project()}</div>
  </li>
{:else}
  <li>
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      class="flex w-full items-start gap-3.5 rounded-xl bg-background-light p-4 text-left transition-opacity active:opacity-70"
      {onclick}
    >
      <span
        class={[
          "grid size-6 shrink-0 place-items-center rounded-sm",
          checked ? "bg-primary text-background" : "ring-2 ring-foreground/36 ring-inset",
        ]}
      >
        {#if checked}<CheckIcon class="size-4" weight="bold" />{/if}
      </span>
      <span class="min-w-0 flex-1">
        <span class="mb-1 flex text-sm leading-6"><StateBadge state={idea.state} /></span>
        <span class="block text-pretty wrap-anywhere whitespace-pre-wrap">{idea.text}</span>
        {@render note()}
        <span class="mt-2 flex items-start justify-between gap-4 text-ui text-foreground/80">
          {@render project()}
          <span class="shrink-0">{when(idea.created)}</span>
        </span>
      </span>
    </button>
  </li>
{/if}
