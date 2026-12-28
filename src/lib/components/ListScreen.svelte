<script lang="ts" module>
  // Coming back from an idea lands where the list was left.
  let scrolled = 0;
</script>

<script lang="ts">
  import MagnifyingGlassIcon from "phosphor-svelte/lib/MagnifyingGlassIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { ideas } from "$lib/ideas.svelte";
  import { nav } from "$lib/nav.svelte";
  import Button from "./Button.svelte";
  import IdeaCard from "./IdeaCard.svelte";
  import NoIdeas from "./NoIdeas.svelte";
  import ProjectFilter from "./ProjectFilter.svelte";
  import ScreenHeader from "./ScreenHeader.svelte";
  import Toast from "./Toast.svelte";

  interface Props {
    sent: boolean;
    filter: string | null;
    onfilter: (project: string | null) => void;
  }

  const { sent, filter, onfilter }: Props = $props();

  const from = $derived(ideas.in_view(sent));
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

  function change_view(sent: boolean) {
    nav.replace({ name: "list", sent });
    scroller.scrollTop = 0;
  }

  function leave() {
    scrolled = 0;
    nav.back();
  }
</script>

{#snippet views()}
  <div class="flex rounded-lg bg-background-darker p-1" role="group" aria-label="Show">
    {#each [false, true] as value (value)}
      <button
        type="button"
        aria-pressed={value === sent}
        class="h-9 min-w-18 rounded-sm px-4 text-[0.9375rem] font-medium text-foreground/80 aria-pressed:bg-background-lightest aria-pressed:text-foreground"
        onclick={() => change_view(value)}
      >
        {value ? "Sent" : "New"}
      </button>
    {/each}
  </div>
{/snippet}

<ScreenHeader title="Ideas" controls={ideas.list.length ? views : undefined}>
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
      <IdeaCard {idea} onclick={() => nav.open({ name: "edit", id: idea.id })} />
    {:else}
      <li class="px-1 text-pretty text-foreground/80"><NoIdeas {sent} {filter} /></li>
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
      <Button onclick={() => nav.open({ name: "export", sent })}>Export</Button>
    {/if}
  </div>
</div>
