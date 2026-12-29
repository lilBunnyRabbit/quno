<script lang="ts" module>
  // Coming back from an idea lands where the list was left.
  let scrolled = 0;
</script>

<script lang="ts">
  import MagnifyingGlassIcon from "phosphor-svelte/lib/MagnifyingGlassIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { ideas } from "$lib/ideas.svelte";
  import { nav } from "$lib/nav.svelte";
  import { ideas_in, VIEWS, type View } from "$lib/states";
  import Button from "./Button.svelte";
  import IdeaCard from "./IdeaCard.svelte";
  import NoIdeas from "./NoIdeas.svelte";
  import ProjectFilter from "./ProjectFilter.svelte";
  import ScreenHeader from "./ScreenHeader.svelte";
  import StateButton from "./StateButton.svelte";
  import Toast from "./Toast.svelte";
  import UpdateSign from "./UpdateSign.svelte";

  interface Props {
    view: View;
    filter: string | null;
    onfilter: (project: string | null) => void;
  }

  const { view, filter, onfilter }: Props = $props();

  const from = $derived(ideas_in(ideas.list, view));
  const shown = $derived(filter === null ? from : from.filter((idea) => idea.project === filter));
  let scroller: HTMLElement;

  function keep_scroll(element: HTMLElement) {
    scroller = element;
    element.scrollTop = scrolled;
  }

  function change_filter(project: string | null) {
    onfilter(project);
    scroller.scrollTop = 0;
  }

  function change_view(view: View) {
    nav.replace({ name: "list", view });
    scroller.scrollTop = 0;
  }

  function leave() {
    scrolled = 0;
    nav.back();
  }
</script>

{#snippet state()}
  <StateButton
    title="Show ideas"
    choices={VIEWS}
    selected={view}
    count={(choice) => ideas_in(ideas.list, choice, filter).length}
    onpick={change_view}
  />
{/snippet}

<ScreenHeader title="Ideas" controls={ideas.list.length ? state : undefined}>
  <UpdateSign />
  {#if ideas.list.length}
    <Button variant="quiet" class="ml-auto" aria-label="Search ideas" onclick={() => nav.open({ name: "search" })}>
      <MagnifyingGlassIcon class="size-5" weight="bold" />
    </Button>
  {/if}
</ScreenHeader>
{#if ideas.list.length}
  <ProjectFilter {filter} {from} onfilter={change_filter} />
{/if}

<div
  {@attach keep_scroll}
  class="min-h-0 flex-1 overflow-y-auto overscroll-contain"
  onscroll={() => (scrolled = scroller.scrollTop)}
>
  <ul class="mx-auto grid max-w-2xl gap-3 px-4 pt-1 pb-6">
    {#each shown as idea (idea.id)}
      <IdeaCard {idea} show_state={view === "all"} onclick={() => nav.open({ name: "edit", id: idea.id })} />
    {:else}
      <li class="px-1 text-pretty text-foreground/80"><NoIdeas {view} {filter} /></li>
    {/each}
    <li class="flex justify-center">
      <Button variant="quiet" class="text-ui! text-foreground/80" onclick={() => nav.open({ name: "sync" })}>
        Sync and login
      </Button>
    </li>
  </ul>
</div>

<Toast />
<div
  class="shrink-0 border-t border-foreground/8 bg-background-light pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]"
>
  <div class="mx-auto flex max-w-2xl gap-2 px-4">
    <Button variant="primary" class="flex-1" onclick={leave}>
      <PlusIcon class="size-5" weight="bold" />New idea
    </Button>
    {#if from.length}
      <Button onclick={() => nav.open({ name: "select", view })}>Select</Button>
    {/if}
  </div>
</div>
