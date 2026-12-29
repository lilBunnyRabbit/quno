<script lang="ts">
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import CopyIcon from "phosphor-svelte/lib/CopyIcon";
  import DownloadSimpleIcon from "phosphor-svelte/lib/DownloadSimpleIcon";
  import ShareNetworkIcon from "phosphor-svelte/lib/ShareNetworkIcon";
  import { tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import type { State } from "$lib/api";
  import type { Idea } from "$lib/db";
  import { set_state, still_new } from "$lib/edits";
  import { count_ideas, iso_day } from "$lib/format";
  import { ideas } from "$lib/ideas.svelte";
  import { to_markdown } from "$lib/markdown";
  import { nav } from "$lib/nav.svelte";
  import { ideas_in, type View } from "$lib/states";
  import { sync } from "$lib/sync.svelte";
  import { toasts } from "$lib/toast.svelte";
  import Button from "./Button.svelte";
  import IdeaCard from "./IdeaCard.svelte";
  import NoIdeas from "./NoIdeas.svelte";
  import ProjectFilter from "./ProjectFilter.svelte";
  import ScreenHeader from "./ScreenHeader.svelte";
  import StateMenu from "./StateMenu.svelte";
  import StateTabs from "./StateTabs.svelte";
  import Toast from "./Toast.svelte";

  interface Props {
    view: View;
    filter: string | null;
    onfilter: (project: string | null) => void;
  }

  const { view, filter, onfilter }: Props = $props();

  const menu = $props.id();
  const can_share = "share" in navigator;
  const DOUBLE_TAP_MS = 400;
  /** The exported ideas, until the owner says whether the agents got them. `fresh` counts the ones still New. */
  let asking = $state.raw<{ ids: string[]; text: string; fresh: number } | null>(null);
  let asked_at = -Infinity;
  let scroller: HTMLElement;
  const selected = new SvelteSet<string>();
  let list: HTMLElement;
  const from = $derived(ideas_in(ideas.list, view));
  const shown = $derived(filter === null ? from : from.filter((idea) => idea.project === filter));
  const picked = $derived(ideas.list.filter((idea) => selected.has(idea.id)));
  const picked_shown = $derived(shown.filter((idea) => selected.has(idea.id)).length);
  const all_shown = $derived(shown.length > 0 && picked_shown === shown.length);

  function change_filter(project: string | null) {
    onfilter(project);
    scroller.scrollTop = 0;
  }

  function change_view(view: View) {
    nav.replace({ name: "select", view });
    scroller.scrollTop = 0;
  }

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
    const fresh = still_new(done).length;
    if (!fresh) {
      toasts.show(text);
      return;
    }
    toasts.hide();
    asking = { ids: done.map(({ id }) => id), text, fresh };
    asked_at = performance.now();
  }

  /** The second half of a double tap on an export button must not answer the question that took its place. */
  const just_asked = (): boolean => performance.now() - asked_at < DOUBLE_TAP_MS;

  async function mark() {
    if (!asking || just_asked()) return;
    const asked = asking;
    asking = null;
    if (!(await move(asked.ids, "in_progress", "new"))) asking = asked;
  }

  async function move(ids: readonly string[], state: State, from?: State): Promise<boolean> {
    const moved = await set_state(ids, state, from);
    if (moved) for (const id of ids) selected.delete(id);
    return moved;
  }

  async function set_picked(state: State) {
    await move(picked.map(({ id }) => id), state);
    await tick();
    // The button is disabled now, because nothing is picked any more, and lost the focus.
    if (document.activeElement?.matches("body, :disabled")) list.querySelector<HTMLElement>("[role=checkbox]")?.focus({ preventScroll: true });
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

<ScreenHeader title="Select ideas">
  {#snippet controls()}
    <div class="mr-3 flex min-w-0 flex-1"><ProjectFilter {filter} {from} onfilter={change_filter} /></div>
  {/snippet}
</ScreenHeader>
<StateTabs {view} {filter} onview={change_view} />

<div bind:this={scroller} class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
  <ul
    bind:this={list}
    class={["mx-auto grid max-w-2xl gap-3 px-4 pt-3 pb-6 transition-opacity", asking && "opacity-60"]}
    inert={asking !== null}
  >
    {#each shown as idea (idea.id)}
      <IdeaCard {idea} checked={selected.has(idea.id)} onclick={() => toggle(idea.id)} />
    {:else}
      <li class="px-1 text-pretty text-foreground/80"><NoIdeas {view} {filter} /></li>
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
          {asking.text}. Mark as in progress?
        {:else}
          {picked.length ? `${count_ideas(picked.length)} selected` : "Pick ideas"}
          {#if picked.length > picked_shown}
            <span class="block text-ui font-normal text-foreground/80">{picked.length - picked_shown} not shown</span>
          {/if}
        {/if}
      </p>
      {#if !asking && shown.length}
        <Button variant="quiet" class="-mr-3" onclick={toggle_shown}>{all_shown ? "Select none" : "Select all"}</Button>
      {/if}
    </div>
    {#if !asking}
      <div class="mt-1 grid">
        <Button popovertarget={menu} style="anchor-name: --{menu}" aria-haspopup="menu" disabled={!picked.length}>
          Set state<CaretDownIcon class="size-4 shrink-0" weight="bold" />
        </Button>
        <StateMenu id={menu} onpick={set_picked} />
      </div>
    {/if}
    <div class="mt-2 flex gap-2 *:flex-auto">
      {#if asking}
        <Button variant="primary" class="px-2!" onclick={mark}>
          <CheckIcon class="size-5" weight="bold" />Mark as in progress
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
          ? `${asking.fresh === 1 ? "1 new idea moves" : `${asking.fresh} new ideas move`} to In progress. Keep in New if this was only a backup.`
          : `${count_ideas(sync.only_here.length)} ${sync.only_here.length === 1 ? "is" : "are"} saved only on this device. Copy or download now and then as a backup.`}
      </p>
    {/if}
  </div>
</div>
