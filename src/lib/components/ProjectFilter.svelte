<script lang="ts">
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import type { Idea } from "$lib/db";
  import { count_ideas } from "$lib/format";
  import { ideas } from "$lib/ideas.svelte";
  import ProjectSheet from "./ProjectSheet.svelte";

  interface Props {
    filter: string | null;
    /** The ideas the filter chooses from. */
    from: readonly Idea[];
    /** For screens without tabs, which show the count otherwise. */
    show_count?: boolean;
    onfilter: (project: string | null) => void;
  }

  const { filter, from, show_count = false, onfilter }: Props = $props();

  const count_in = (project: string | null): number =>
    project === null ? from.length : from.filter((idea) => idea.project === project).length;

  let picking = $state(false);
  const options = $derived([
    { label: "All projects", value: null },
    ...(ideas.list.some((idea) => !idea.project) ? [{ label: "No project", value: "" }] : []),
  ]);
</script>

<button
  type="button"
  class="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg bg-background-darker px-3 text-left text-[0.9375rem] font-medium ring-1 ring-foreground/36 ring-inset"
  aria-haspopup="dialog"
  onclick={() => (picking = true)}
>
  <span class="sr-only">Project:</span>
  <span class="min-w-0 flex-1 truncate">{filter === null ? "All projects" : filter || "No project"}</span>
  {#if show_count}
    <span class="shrink-0 text-ui font-normal text-foreground/80">{count_ideas(count_in(filter))}</span>
  {/if}
  <CaretDownIcon class="size-4 shrink-0" weight="bold" />
</button>

{#if picking}
  <ProjectSheet
    title="Show ideas from"
    projects={ideas.projects.map((project) => ({ ...project, count: count_in(project.name) }))}
    {options}
    selected={filter}
    onpick={onfilter}
    onclose={() => (picking = false)}
  />
{/if}
