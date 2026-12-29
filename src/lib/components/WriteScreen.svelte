<script lang="ts">
  import CaretRightIcon from "phosphor-svelte/lib/CaretRightIcon";
  import type { Idea } from "$lib/db";
  import { draft } from "$lib/draft.svelte";
  import { show_undone } from "$lib/edits";
  import { count_new } from "$lib/format";
  import { ideas } from "$lib/ideas.svelte";
  import { nav } from "$lib/nav.svelte";
  import { ideas_in } from "$lib/states";
  import { sync } from "$lib/sync.svelte";
  import { toasts } from "$lib/toast.svelte";
  import Button from "./Button.svelte";
  import IdeaEditor from "./IdeaEditor.svelte";
  import Mark from "./Mark.svelte";
  import SyncSign from "./SyncSign.svelte";

  ideas.refresh_recent();

  async function save(project: string) {
    const sent = draft.text;
    const idea = await ideas.add(sent, project);
    draft.set(draft.text.startsWith(sent) ? draft.text.slice(sent.length) : draft.text);
    toasts.show(idea.project ? `Saved to ${idea.project}` : "Saved", { label: "Undo", run: () => undo(idea, sent) });
  }

  async function undo(idea: Idea, sent: string) {
    try {
      if (!(await ideas.undo_add(idea))) {
        show_undone({ undone: 0, total: 1 });
        return;
      }
    } catch {
      toasts.error("Couldn't undo. The idea is still saved.");
      return;
    }
    draft.set(draft.text.trim() ? `${sent}\n\n${draft.text}` : sent);
  }
</script>

<IdeaEditor
  bind:text={() => draft.text, (next) => draft.set(next)}
  projects={ideas.recent}
  hint={ideas.recent.length ? "Tap a project to save the idea there" : "Save it as it is, or add a project"}
  save_label="Save without a project"
  onsave={save}
>
  {#snippet header()}
    <header
      class="group mx-auto flex min-h-15 w-full max-w-2xl shrink-0 items-center gap-2.5 pt-[env(safe-area-inset-top)] pr-1 pl-4 short:min-h-11"
    >
      <Mark class="size-6 text-primary" />
      <!-- On a narrow phone the sign needs the room of the name. -->
      <h1 class="text-lg font-semibold max-[23.5rem]:group-has-data-sign:sr-only">quno</h1>
      <div class="flex min-w-0 flex-1"><SyncSign /></div>
      {#if !ideas.readable}
        <p class="pr-3 text-ui text-error">Can't read your saved ideas</p>
      {:else if ideas.list.length}
        <Button variant="quiet" onclick={() => nav.open({ name: "list" })}>
          {count_new(ideas_in(ideas.list, "new").length)}
          <CaretRightIcon class="size-5" weight="bold" />
        </Button>
      {:else if !sync.waiting && (sync.login === "in" || (sync.login === "unknown" && sync.problem))}
        <!-- Without ideas there is no list, which has this link otherwise. -->
        <Button variant="quiet" class="text-ui! text-foreground/80" onclick={() => nav.open({ name: "sync" })}>
          Sync and login
        </Button>
      {/if}
    </header>
  {/snippet}
</IdeaEditor>
