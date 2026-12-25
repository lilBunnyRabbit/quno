<script lang="ts">
  import CopyIcon from "phosphor-svelte/lib/CopyIcon";
  import DownloadSimpleIcon from "phosphor-svelte/lib/DownloadSimpleIcon";
  import ShareNetworkIcon from "phosphor-svelte/lib/ShareNetworkIcon";
  import { SvelteSet } from "svelte/reactivity";
  import { count_ideas, iso_day } from "$lib/format";
  import { ideas } from "$lib/ideas.svelte";
  import { to_markdown } from "$lib/markdown";
  import { toasts } from "$lib/toast.svelte";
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

  const can_share = "share" in navigator;
  const selected = new SvelteSet<string>();
  const shown = $derived(filter === null ? ideas.list : ideas.list.filter((idea) => idea.project === filter));
  const picked = $derived(ideas.list.filter((idea) => selected.has(idea.id)));
  const picked_shown = $derived(shown.filter((idea) => selected.has(idea.id)).length);
  const all_shown = $derived(shown.length > 0 && picked_shown === shown.length);

  function toggle(id: string) {
    if (!selected.delete(id)) selected.add(id);
  }

  function toggle_shown() {
    const clear = all_shown;
    for (const { id } of shown) {
      if (clear) selected.delete(id);
      else selected.add(id);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(to_markdown(picked));
      toasts.show(`${count_ideas(picked.length)} copied`);
    } catch {
      toasts.error("Couldn't copy. Download the file instead.");
    }
  }

  async function share() {
    try {
      await navigator.share({ text: to_markdown(picked) });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toasts.error("Couldn't share. Copy or download instead.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([to_markdown(picked)], { type: "text/markdown" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `quno-ideas-${iso_day(Date.now())}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
</script>

<ScreenHeader title="Export" />
<ProjectFilter {filter} count={shown.length} {onfilter} />

<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
  <ul class="mx-auto grid max-w-2xl gap-3 px-4 pt-1 pb-6">
    {#each shown as idea (idea.id)}
      <IdeaCard {idea} checked={selected.has(idea.id)} onclick={() => toggle(idea.id)} />
    {/each}
  </ul>
</div>

<Toast />
<div
  class="shrink-0 border-t border-foreground/8 bg-background-light pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))]"
>
  <div class="mx-auto max-w-2xl px-4">
    <div class="flex min-h-11 items-center justify-between gap-2">
      <p class="font-semibold" aria-live="polite">
        {picked.length ? `${count_ideas(picked.length)} selected` : "Pick ideas to export"}
        {#if picked.length > picked_shown}
          <span class="block text-ui font-normal text-foreground/80">{picked.length - picked_shown} not shown</span>
        {/if}
      </p>
      <Button variant="quiet" class="-mr-3" onclick={toggle_shown}>{all_shown ? "Select none" : "Select all"}</Button>
    </div>
    <div class="mt-1 flex gap-2 *:flex-auto">
      <Button variant="primary" class="px-2!" disabled={!picked.length} onclick={copy}>
        <CopyIcon class="size-5" weight="bold" />Copy
      </Button>
      {#if can_share}
        <Button class="px-2!" disabled={!picked.length} onclick={share}>
          <ShareNetworkIcon class="size-5" weight="bold" />Share
        </Button>
      {/if}
      <Button class="px-2!" disabled={!picked.length} onclick={download}>
        <DownloadSimpleIcon class="size-5" weight="bold" />Download
      </Button>
    </div>
    <p class="mt-3 text-ui text-balance text-foreground/80">
      Your ideas are saved only on this device. Export them now and then to keep a copy.
    </p>
  </div>
</div>
