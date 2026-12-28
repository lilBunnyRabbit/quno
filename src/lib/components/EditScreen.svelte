<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { is_sent } from "$lib/db";
  import { edits, leave_edit, leave_failed_delete, save_edit, show_saved, undo_delete } from "$lib/edits";
  import { ideas } from "$lib/ideas.svelte";
  import { nav } from "$lib/nav.svelte";
  import { toasts } from "$lib/toast.svelte";
  import Button from "./Button.svelte";
  import IdeaEditor from "./IdeaEditor.svelte";
  import ScreenHeader from "./ScreenHeader.svelte";

  const props: { id: string } = $props();

  // Read once: saving goes on after this screen is gone, when the prop no longer has a value.
  const id = untrack(() => props.id);
  const idea = ideas.find(id);
  const sent = $derived.by(() => {
    const now = ideas.find(id);
    return now !== undefined && is_sent(now);
  });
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
    edits.set(id, next);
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

  async function make_new() {
    const state = ideas.find(id)?.state ?? "new";
    try {
      await ideas.set_state([id], "new");
    } catch {
      toasts.error("Couldn't move the idea to New");
      return;
    }
    toasts.show("Moved to New", {
      label: "Undo",
      run: () => ideas.set_state([id], state).catch(() => toasts.error("Couldn't undo. The idea is still in New.")),
    });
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
    <ScreenHeader title={sent ? "Sent idea" : "Edit idea"}>
      {#if sent}
        <Button variant="quiet" onmousedown={(event) => event.preventDefault()} onclick={make_new}>Move to New</Button>
      {/if}
      <Button variant="danger" onclick={remove}>Delete</Button>
    </ScreenHeader>
  {/snippet}
</IdeaEditor>
