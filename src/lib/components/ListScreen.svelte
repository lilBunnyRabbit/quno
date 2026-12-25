<script lang="ts" module>
  // Coming back from an idea lands where the list was left.
  let scrolled = 0;
</script>

<script lang="ts">
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { ideas } from "$lib/ideas.svelte";
  import { nav } from "$lib/nav.svelte";
  import Button from "./Button.svelte";
  import IdeaCard from "./IdeaCard.svelte";
  import ProjectFilter from "./ProjectFilter.svelte";
  import ScreenHeader from "./ScreenHeader.svelte";
  import Toast from "./Toast.svelte";

  interface Props {
    filter: string | null;
    onfilter: (project: string | null) => void;
  }

  const { filter, onfilter }: Props = $props();

  const shown = $derived(filter === null ? ideas.list : ideas.list.filter((idea) => idea.project === filter));
  let scroller: HTMLElement;

  function keep_scroll(element: HTMLElement) {
    scroller = element;
    element.scrollTop = scrolled;
  }

  function change_filter(project: string | null) {
    onfilter(project);
    scroller.scrollTop = 0;
  }

  function leave() {
    scrolled = 0;
    nav.back();
  }
</script>

<ScreenHeader title="Ideas" />
{#if ideas.list.length}
  <ProjectFilter {filter} count={shown.length} onfilter={change_filter} />
{/if}

<div
  {@attach keep_scroll}
  class="min-h-0 flex-1 overflow-y-auto overscroll-contain"
  onscroll={() => (scrolled = scroller.scrollTop)}
>
  <ul class="mx-auto grid max-w-2xl gap-3 px-4 pt-1 pb-6">
    {#each shown as idea (idea.id)}
      <IdeaCard {idea} onclick={() => nav.open({ name: "edit", id: idea.id })} />
    {:else}
      <li class="px-1 text-foreground/80">No ideas yet. The ones you save show up here.</li>
    {/each}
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
    {#if ideas.list.length}
      <Button onclick={() => nav.open({ name: "export" })}>Export</Button>
    {/if}
  </div>
</div>
