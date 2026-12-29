<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { Idea } from "$lib/db";
  import { edits, keep_typed, leave_edit, leave_failed_delete, save_edit, set_state, show_saved, undo_delete } from "$lib/edits";
  import { when } from "$lib/format";
  import { ideas } from "$lib/ideas.svelte";
  import { nav } from "$lib/nav.svelte";
  import { toasts } from "$lib/toast.svelte";
  import Button from "./Button.svelte";
  import IdeaEditor from "./IdeaEditor.svelte";
  import ScreenHeader from "./ScreenHeader.svelte";
  import StateLabel from "./StateLabel.svelte";

  const props: { id: string } = $props();

  // Read once: saving goes on after this screen is gone, when the prop no longer has a value.
  const id = untrack(() => props.id);
  const idea = ideas.find(id);
  /** With the state as it is now. The text and the project on screen stay those of `idea`. */
  const current = $derived(ideas.find(id) ?? idea);
  const project = idea?.project ?? "";
  const names = ideas.projects.map((project) => project.name);
  const projects = !project || names.slice(0, 5).includes(project) ? names : [project, ...names];

  let text = $state(edits.get(id) ?? idea?.text ?? "");
  let target = project;
  let finished = false;
  let left = false;

  // A pending Undo could delete or change the idea that is now open.
  toasts.hide();

  function change(next: string) {
    text = next;
    if (idea) keep_typed(idea, next);
  }

  async function save(project: string) {
    if (finished || !idea) return;
    target = project;
    let saved;
    try {
      saved = await save_edit(idea, text, project);
    } catch (error) {
      target = idea.project;
      throw error;
    }
    if (left) return;
    finished = true;
    nav.back();
    show_saved(saved);
  }

  async function remove() {
    if (finished || !idea) return;
    finished = true;
    let removed;
    try {
      removed = (await ideas.remove(id)) ?? idea;
    } catch {
      finished = false;
      if (left) await leave_failed_delete(idea, text);
      else toasts.error("Couldn't delete the idea");
      return;
    }
    const typed = edits.get(id);
    edits.drop(id);
    if (!left) nav.back();
    toasts.show("Idea deleted", {
      label: "Undo",
      run: () => undo_delete(removed, typed).catch(() => toasts.error("Couldn't bring the idea back")),
    });
  }

  onDestroy(() => {
    left = true;
    if (!finished && idea) void leave_edit(idea, text, target);
  });
</script>

{#snippet set_by(idea: Idea)}
  Set by {idea.state_by === "owner" ? "you" : idea.state_by}
{/snippet}

<IdeaEditor
  bind:text={() => text, change}
  {projects}
  current={project}
  hint="Tap a project to move the idea there"
  save_label="Save changes"
  sheet_options={project ? [{ label: "No project", value: "" }] : []}
  onsave={save}
>
  {#snippet header()}
    <!-- The state has its own row, and moves up in place of the title when the keyboard leaves little height. -->
    <ScreenHeader title="Edit idea" class="flex-wrap short:min-h-11 short:flex-nowrap">
      {#snippet controls()}
        <span aria-hidden="true" class="flex min-h-15 flex-1 items-center text-lg font-semibold short:hidden">Edit idea</span>
        {#if current}
          <div class="order-last flex min-w-0 basis-full items-center gap-3 px-4 short:order-none short:flex-1 short:basis-0 short:px-0">
            <StateLabel state={current.state} onpick={(state) => set_state([id], state)} />
            {#if current.state_by !== null}
              <p class="min-w-0 text-ui wrap-anywhere text-foreground/80 short:max-sm:hidden">
                {@render set_by(current)}
                {#if current.state_at !== null}<span class="block">{when(current.state_at)}</span>{/if}
              </p>
            {/if}
          </div>
        {/if}
      {/snippet}
      <Button variant="danger" onclick={remove}>Delete</Button>
    </ScreenHeader>
  {/snippet}
  {#snippet details()}
    {#if current && (current.note || current.state_by !== null)}
      <div
        class={[
          "mx-auto max-h-32 w-full max-w-2xl shrink-0 overflow-y-auto px-5 pb-3 text-ui wrap-anywhere text-foreground/80 short:max-h-13",
          !current.note && "hidden short:max-sm:block",
        ]}
      >
        {#if current.state_by !== null}
          <!-- Only where the header has no room for it. -->
          <p class="hidden short:max-sm:block">
            {@render set_by(current)}{current.state_at === null ? "" : ` · ${when(current.state_at)}`}
          </p>
        {/if}
        {#if current.note}
          <p class="whitespace-pre-wrap">Agent's note: {current.note}</p>
        {/if}
      </div>
    {/if}
  {/snippet}
</IdeaEditor>
