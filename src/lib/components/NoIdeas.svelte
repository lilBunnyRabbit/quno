<script lang="ts">
  import { STATES } from "$lib/api";
  import { ideas } from "$lib/ideas.svelte";
  import { ideas_in, VIEW_NAMES, type View } from "$lib/states";

  interface Props {
    view: View;
    filter: string | null;
  }

  const { view, filter }: Props = $props();

  const place = $derived(filter === null ? "" : filter ? ` in ${filter}` : " without a project");
  const elsewhere = $derived(
    STATES.flatMap((state) => {
      const count = ideas_in(ideas.list, state, filter).length;
      return count ? `${VIEW_NAMES[state]} (${count})` : [];
    }),
  );
</script>

<!-- Says where the ideas are, so an empty view never looks like lost ideas. -->
{#if !ideas.list.length}
  No ideas yet. The ones you save show up here.
{:else}
  No ideas under {VIEW_NAMES[view]}{place}. Look under {elsewhere.join(", ")}.
{/if}
