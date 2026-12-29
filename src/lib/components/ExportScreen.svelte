<script lang="ts">
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import CopyIcon from "phosphor-svelte/lib/CopyIcon";
  import DownloadSimpleIcon from "phosphor-svelte/lib/DownloadSimpleIcon";
  import ShareNetworkIcon from "phosphor-svelte/lib/ShareNetworkIcon";
  import { SvelteSet } from "svelte/reactivity";
  import type { Idea } from "$lib/db";
  import { show_undone } from "$lib/edits";
  import { count_ideas, iso_day } from "$lib/format";
  import { ideas } from "$lib/ideas.svelte";
  import { to_markdown } from "$lib/markdown";
  import { sync } from "$lib/sync.svelte";
  import { toasts } from "$lib/toast.svelte";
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

  const can_share = "share" in navigator;
  const DOUBLE_TAP_MS = 400;
  /** The exported ideas, until the owner says whether the agents got them. */
  let asking = $state.raw<{ ids: string[]; text: string } | null>(null);
  let asked_at = -Infinity;
  const selected = new SvelteSet<string>();
  const from = $derived(ideas.in_view(sent));
  const shown = $derived(filter === null ? from : from.filter((idea) => idea.project === filter));
  const picked = $derived(from.filter((idea) => selected.has(idea.id)));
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

  function exported(done: readonly Idea[], how: string) {
    const text = `${count_ideas(done.length)} ${how}`;
    if (sent) {
      toasts.show(text);
      return;
    }
    toasts.hide();
    asking = { ids: done.map(({ id }) => id), text };
    asked_at = performance.now();
  }

  /** The second half of a double tap on an export button must not answer the question that took its place. */
  const just_asked = (): boolean => performance.now() - asked_at < DOUBLE_TAP_MS;

  async function mark_sent() {
    if (!asking || just_asked()) return;
    const { ids } = asking;
    let marked: string[];
    try {
      marked = (await ideas.set_state(ids, "in_progress", "new")).map(({ id }) => id);
    } catch {
      toasts.error("Couldn't mark them as sent. Try again.");
      return;
    }
    asking = null;
    for (const id of ids) selected.delete(id);
    if (!marked.length) {
      toasts.show("Not marked, no longer new");
      return;
    }
    toasts.show(`${count_ideas(marked.length)} marked as sent`, { label: "Undo", run: () => undo_mark(marked) });
  }

  async function undo_mark(marked: string[]) {
    try {
      const undone = await ideas.set_state(marked, "new", "in_progress");
      show_undone({ undone: undone.length, total: marked.length });
    } catch {
      toasts.error("Couldn't undo. They are still under Sent.");
    }
  }

  async function copy() {
    const done = picked;
    try {
      await navigator.clipboard.writeText(to_markdown(done));
    } catch {
      toasts.error("Couldn't copy. Download the file instead.");
      return;
    }
    exported(done, "copied");
  }

  async function share() {
    const done = picked;
    try {
      await navigator.share({ text: to_markdown(done) });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toasts.error("Couldn't share. Copy or download instead.");
      return;
    }
    exported(done, "shared");
  }

  function download() {
    const url = URL.createObjectURL(new Blob([to_markdown(picked)], { type: "text/markdown" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `quno-ideas-${iso_day(Date.now())}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    exported(picked, "downloaded");
  }
</script>

<ScreenHeader title={sent ? "Export sent ideas" : "Export new ideas"} />
<ProjectFilter {filter} {from} {onfilter} />

<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
  <ul
    class={["mx-auto grid max-w-2xl gap-3 px-4 pt-1 pb-6 transition-opacity", asking && "opacity-60"]}
    inert={asking !== null}
  >
    {#each shown as idea (idea.id)}
      <IdeaCard {idea} checked={selected.has(idea.id)} onclick={() => toggle(idea.id)} />
    {:else}
      <li class="px-1 text-pretty text-foreground/80"><NoIdeas {sent} {filter} /></li>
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
        {#if asking}
          {asking.text}. Mark as sent?
        {:else}
          {picked.length ? `${count_ideas(picked.length)} selected` : "Pick ideas to export"}
          {#if picked.length > picked_shown}
            <span class="block text-ui font-normal text-foreground/80">{picked.length - picked_shown} not shown</span>
          {/if}
        {/if}
      </p>
      {#if !asking && shown.length}
        <Button variant="quiet" class="-mr-3" onclick={toggle_shown}>{all_shown ? "Select none" : "Select all"}</Button>
      {/if}
    </div>
    <div class="mt-1 flex gap-2 *:flex-auto">
      {#if asking}
        <Button variant="primary" class="px-2!" onclick={mark_sent}>
          <CheckIcon class="size-5" weight="bold" />Mark as sent
        </Button>
        <Button
          class="px-2!"
          onclick={() => {
            if (!just_asked()) asking = null;
          }}>Keep in New</Button
        >
      {:else}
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
      {/if}
    </div>
    {#if asking || sync.only_here.length}
      <p class="mt-3 text-ui text-balance text-foreground/80">
        {asking
          ? "Sent ideas move to the Sent list. Keep them in New if this was only a backup."
          : `${count_ideas(sync.only_here.length)} ${sync.only_here.length === 1 ? "is" : "are"} saved only on this device. Export now and then to keep a copy.`}
      </p>
    {/if}
  </div>
</div>
