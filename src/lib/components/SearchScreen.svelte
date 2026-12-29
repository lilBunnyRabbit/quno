<script lang="ts" module>
  /** The search an idea was opened from, so coming back finds it as it was left. */
  let left: { query: string; scrolled: number } | null = null;
</script>

<script lang="ts">
  import MagnifyingGlassIcon from "phosphor-svelte/lib/MagnifyingGlassIcon";
  import { set_state } from "$lib/edits";
  import { ideas } from "$lib/ideas.svelte";
  import { nav } from "$lib/nav.svelte";
  import { search_ideas } from "$lib/search";
  import IdeaCard from "./IdeaCard.svelte";
  import ProjectFilter from "./ProjectFilter.svelte";
  import ScreenHeader from "./ScreenHeader.svelte";
  import Toast from "./Toast.svelte";

  interface Props {
    filter: string | null;
    onfilter: (project: string | null) => void;
  }

  const { filter, onfilter }: Props = $props();

  const before = left;
  left = null;
  let query = $state(before?.query ?? "");
  const from = $derived(search_ideas(ideas.list, query));
  const shown = $derived(filter === null ? from : from.filter((idea) => idea.project === filter));
  const place = $derived(filter === null ? "" : filter ? ` in ${filter}` : " without a project");
  let field: HTMLInputElement;
  let scroller: HTMLElement;

  function start(element: HTMLInputElement) {
    field = element;
    // Results that are already there would be covered by the keyboard.
    if (!query) element.focus();
  }

  function keep_scroll(element: HTMLElement) {
    scroller = element;
    element.scrollTop = before?.scrolled ?? 0;
  }

  function open(id: string) {
    left = { query, scrolled: scroller.scrollTop };
    nav.open({ name: "edit", id });
  }
</script>

<ScreenHeader title="Search ideas">
  {#snippet controls()}
    <form
      class="relative mr-3 flex-1"
      role="search"
      onsubmit={(event) => {
        event.preventDefault();
        field.blur();
      }}
    >
      <MagnifyingGlassIcon
        class="pointer-events-none absolute top-3 left-3.5 size-5 text-foreground/65"
        weight="bold"
      />
      <input
        {@attach start}
        bind:value={query}
        oninput={() => (scroller.scrollTop = 0)}
        class="h-11 w-full rounded-lg bg-background-darker pr-3.5 pl-11 caret-primary ring-1 ring-foreground/36 outline-none ring-inset focus:ring-2 focus:ring-cottontail"
        type="text"
        enterkeyhint="search"
        autocomplete="off"
        aria-label="Search all ideas"
        placeholder="Search all ideas"
      />
    </form>
  {/snippet}
</ScreenHeader>
<div class="mx-auto flex w-full max-w-2xl shrink-0 px-4 pb-3">
  <ProjectFilter
    {filter}
    {from}
    show_count
    onfilter={(project) => {
      onfilter(project);
      scroller.scrollTop = 0;
    }}
  />
</div>

<div {@attach keep_scroll} class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
  <ul class="mx-auto grid max-w-2xl gap-3 px-4 pt-1 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
    {#each shown as idea (idea.id)}
      <IdeaCard {idea} onclick={() => open(idea.id)} onstate={(state) => set_state([idea.id], state)} />
    {:else}
      <li class="px-1 text-pretty text-foreground/80">Nothing found{place}.</li>
    {/each}
  </ul>
</div>

<Toast />
<div class="h-[env(safe-area-inset-bottom)] shrink-0"></div>
