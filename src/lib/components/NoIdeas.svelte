<script lang="ts">
  import { count_ideas } from "$lib/format";
  import { ideas } from "$lib/ideas.svelte";

  interface Props {
    sent: boolean;
    filter: string | null;
  }

  const { sent, filter }: Props = $props();

  const place = $derived(filter === null ? "" : filter ? ` in ${filter}` : " without a project");
  const elsewhere = $derived(ideas.in_view(!sent).filter((idea) => filter === null || idea.project === filter).length);
</script>

<!-- Says where the ideas went, so an empty view never looks like lost ideas. -->
{#if !ideas.list.length}
  No ideas yet. The ones you save show up here.
{:else if sent}
  No sent ideas{place}. Export ideas and mark them as sent to move them here.
{:else}
  No new ideas{place}. {elsewhere === 1 ? "1 idea is" : `${count_ideas(elsewhere)} are`} under Sent.
{/if}
