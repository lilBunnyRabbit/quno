<script lang="ts">
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import type { Idea } from "$lib/db";
  import { when } from "$lib/format";
  import { VIEW_NAMES } from "$lib/states";

  interface Props {
    idea: Idea;
    /** Set while choosing ideas: the card is then a checkbox. */
    checked?: boolean;
    /** For lists that mix ideas in different states. */
    show_state?: boolean;
    onclick: () => void;
  }

  const { idea, checked, show_state = false, onclick }: Props = $props();
</script>

<li>
  <button
    type="button"
    role={checked === undefined ? undefined : "checkbox"}
    aria-checked={checked}
    class="flex w-full items-start gap-3.5 rounded-xl bg-background-light p-4 text-left transition-opacity active:opacity-70"
    {onclick}
  >
    {#if checked !== undefined}
      <span
        class={[
          "grid size-6 shrink-0 place-items-center rounded-sm",
          checked ? "bg-primary text-background" : "ring-2 ring-foreground/36 ring-inset",
        ]}
      >
        {#if checked}<CheckIcon class="size-4" weight="bold" />{/if}
      </span>
    {/if}
    <span class="min-w-0 flex-1">
      <span class="block text-pretty wrap-anywhere whitespace-pre-wrap">{idea.text}</span>
      {#if idea.note}
        <span class="mt-2 line-clamp-2 text-ui wrap-anywhere text-foreground/80">Note: {idea.note}</span>
      {/if}
      <span class="mt-2 flex items-start justify-between gap-4 text-ui text-foreground/80">
        <span class="min-w-0 wrap-anywhere">
          <span class={idea.project && "font-semibold text-primary"}>{idea.project || "No project"}</span>
          {#if show_state}
            <span class="whitespace-nowrap">· {VIEW_NAMES[idea.state]}</span>
          {/if}
        </span>
        <span class="shrink-0">{when(idea.created)}</span>
      </span>
    </span>
  </button>
</li>
