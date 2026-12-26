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
    onfilter: (project: string | null) => void;
  }

  const { filter, from, onfilter }: Props = $props();

  const count_in = (project: string | null): number =>
    project === null ? from.length : from.filter((idea) => idea.project === project).length;

  let picking = $state(false);
  const options = $derived([
    { label: "All projects", value: null },
    ...(ideas.list.some((idea) => !idea.project) ? [{ label: "No project", value: "" }] : []),
  ]);
</script>

<div class="mx-auto w-full max-w-2xl shrink-0 px-4 pb-3">
  <button
    type="button"
    class="flex min-h-11 w-full items-center gap-3 rounded-lg bg-background-darker px-4 py-2 text-left text-[0.9375rem] font-medium ring-1 ring-foreground/36 ring-inset"
    aria-haspopup="dialog"
    onclick={() => (picking = true)}
  >
    <span class="min-w-0 flex-1 truncate">{filter === null ? "All projects" : filter || "No project"}</span>
    <span class="shrink-0 text-ui font-normal text-foreground/80">{count_ideas(count_in(filter))}</span>
    <CaretDownIcon class="size-5 shrink-0" weight="bold" />
  </button>
</div>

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
