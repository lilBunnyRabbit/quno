<script lang="ts">
  import CaretRightIcon from "phosphor-svelte/lib/CaretRightIcon";
  import { draft } from "$lib/draft.svelte";
  import { count_ideas } from "$lib/format";
  import { ideas } from "$lib/ideas.svelte";
  import { nav } from "$lib/nav.svelte";
  import { toasts } from "$lib/toast.svelte";
  import Button from "./Button.svelte";
  import IdeaEditor from "./IdeaEditor.svelte";
  import Mark from "./Mark.svelte";

  let warned = false;

  ideas.refresh_recent();

  function change(next: string) {
    if (draft.set(next) || warned) return;
    warned = true;
    toasts.error("This phone can't keep a draft. Save before you close the app.");
  }

  async function save(project: string) {
    const sent = draft.text;
    const idea = await ideas.add(sent, project);
    change(draft.text.startsWith(sent) ? draft.text.slice(sent.length) : draft.text);
    toasts.show(idea.project ? `Saved to ${idea.project}` : "Saved", { label: "Undo", run: () => undo(idea.id, sent) });
  }

  async function undo(id: string, sent: string) {
    try {
      await ideas.remove(id);
    } catch {
      toasts.error("Couldn't undo. The idea is still saved.");
      return;
    }
    change(draft.text.trim() ? `${sent}\n\n${draft.text}` : sent);
  }
</script>

<IdeaEditor
  bind:text={() => draft.text, change}
  projects={ideas.recent}
  hint={ideas.recent.length ? "Tap a project to save the idea there" : "Save it as it is, or add a project"}
  save_label="Save without a project"
  onsave={save}
>
  {#snippet header()}
    <header
      class="mx-auto flex min-h-15 w-full max-w-2xl shrink-0 items-center gap-2.5 pt-[env(safe-area-inset-top)] pr-1 pl-4 short:min-h-11"
    >
      <Mark class="size-6 text-primary" />
      <h1 class="flex-1 text-lg font-semibold">quno</h1>
      {#if !ideas.readable}
        <p class="pr-3 text-ui text-error">Can't read your saved ideas</p>
      {:else if ideas.list.length}
        <Button variant="quiet" onclick={() => nav.open({ name: "list" })}>
          {count_ideas(ideas.list.length)}
          <CaretRightIcon class="size-5" weight="bold" />
        </Button>
      {/if}
    </header>
  {/snippet}
</IdeaEditor>
