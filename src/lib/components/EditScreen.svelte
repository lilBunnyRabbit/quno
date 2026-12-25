<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { clear_edit, read_edit, write_edit } from "$lib/draft.svelte";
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
      run: () => ideas.restore(idea).catch(() => toasts.error("Couldn't bring the idea back")),
    });
  }

  onDestroy(() => {
    if (finished) return;
    clear_edit();
    const left = text;
    if (!idea || left === idea.text) return;
    toasts.show("Changes not saved", {
      label: "Keep editing",
      run: () => {
        write_edit({ id, text: left });
        if (nav.page.name === "write") nav.open({ name: "list" });
        nav.open({ name: "edit", id });
      },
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
