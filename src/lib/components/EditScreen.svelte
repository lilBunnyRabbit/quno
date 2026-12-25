<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { resume_edit } from "$lib/resume-edit";
  import { clear_edit, read_edit, write_edit } from "$lib/draft.svelte";
  import type { Idea } from "$lib/db";
  import { ideas } from "$lib/ideas.svelte";
  import { nav } from "$lib/nav.svelte";
  import { toasts } from "$lib/toast.svelte";
  import Button from "./Button.svelte";
  import IdeaEditor from "./IdeaEditor.svelte";
  import ScreenHeader from "./ScreenHeader.svelte";

  const props: { id: string } = $props();

  // Read once: "Keep editing" runs after this screen is gone, when the prop no longer has a value.
  const id = untrack(() => props.id);
  const idea = ideas.find(id);
  const draft = read_edit();
  let text = $state((draft && draft.id === idea?.id ? draft.text : idea?.text) ?? "");
  let finished = false;

  const names = ideas.projects.map((project) => project.name);
  const project = idea?.project ?? "";
  const projects = !project || names.slice(0, 5).includes(project) ? names : [project, ...names];

  function change(next: string) {
    text = next;
    write_edit({ id, text: next });
  }

  function finish() {
    finished = true;
    clear_edit();
    nav.back();
  }

  async function save(project: string) {
    await ideas.edit(id, text, project);
    finish();
    toasts.show("Changes saved");
  }

  async function remove() {
    if (!idea) return;
    try {
      await ideas.remove(id);
    } catch {
      toasts.error("Couldn't delete the idea");
      return;
    }
    finish();
    toasts.show("Idea deleted", {
      label: "Undo",
      run: () => restore(idea, text),
    });
  }

  async function restore(idea: Idea, left: string) {
    try {
      await ideas.restore(idea);
    } catch {
      toasts.error("Couldn't bring the idea back");
      return;
    }
    if (left !== idea.text) resume_edit({ id, text: left });
  }

  onDestroy(() => {
    if (finished) return;
    const left = text;
    // "Keep editing" on another idea has already stored that idea's text here.
    const stored = read_edit();
    if (stored?.id === id && stored.text === left) clear_edit();
    if (!idea || left === idea.text) return;
    toasts.show("Changes not saved", {
      label: "Keep editing",
      run: () => resume_edit({ id, text: left }),
    });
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
    <ScreenHeader title="Edit idea">
      <Button variant="danger" onclick={remove}>Delete</Button>
    </ScreenHeader>
  {/snippet}
</IdeaEditor>
