<script lang="ts">
  import { prefersReducedMotion } from "svelte/motion";
  import { count_ideas } from "$lib/format";
  import { ideas } from "$lib/ideas.svelte";
  import { ideas_in, VIEW_NAMES, VIEWS, type View } from "$lib/states";

  interface Props {
    view: View;
    filter: string | null;
    onview: (view: View) => void;
  }

  const { view, filter, onview }: Props = $props();

  const last = new Map<View, { filter: string | null; count: number }>();

  /** Shows where an idea went: the count that grew jumps. Another project is no reason to jump. */
  const jump = (choice: View, filter: string | null, count: number) => (element: HTMLElement) => {
    const before = last.get(choice);
    last.set(choice, { filter, count });
    if (!before || before.filter !== filter || count <= before.count || prefersReducedMotion.current) return;
    element.animate([{}, { scale: 1.35, offset: 0.4 }, {}], { duration: 420, easing: "ease-out" });
  };
</script>

<div class="shrink-0 border-b border-foreground/36">
  <div class="mx-auto flex max-w-2xl px-2" role="group" aria-label="Show ideas">
    {#each VIEWS as choice (choice)}
      {const count = $derived(ideas_in(ideas.list, choice, filter).length)}
      <button
        type="button"
        aria-pressed={choice === view}
        aria-label="{VIEW_NAMES[choice]}, {count_ideas(count)}"
        class="min-h-13 flex-auto border-b-3 border-transparent px-1.5 pt-1 text-ui font-medium whitespace-nowrap text-foreground/80 -outline-offset-2 aria-pressed:border-cottontail aria-pressed:font-semibold aria-pressed:text-cottontail"
        onclick={() => onview(choice)}
      >
        <strong {@attach jump(choice, filter, count)} class="block text-[1.0625rem] leading-5.5 font-semibold tabular-nums">
          {count}
        </strong>
        {VIEW_NAMES[choice]}
      </button>
    {/each}
  </div>
</div>
