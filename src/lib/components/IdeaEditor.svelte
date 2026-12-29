<script lang="ts">
  import type { Snippet } from "svelte";
  import { ideas, TooLong } from "$lib/ideas.svelte";
  import Button from "./Button.svelte";
  import ProjectSheet, { type SheetOption } from "./ProjectSheet.svelte";
  import Toast from "./Toast.svelte";

  interface Props {
    text: string;
    header: Snippet;
    /** Below the text, so it never moves the text when it appears. */
    details?: Snippet;
    /** Project buttons, at most `PROJECT_BUTTONS` are shown. */
    projects: readonly string[];
    /** The project the idea is in now. */
    current?: string;
    hint: string;
    save_label: string;
    sheet_options?: readonly SheetOption[];
    /** Rejects when the idea was not saved. */
    onsave: (project: string) => Promise<void>;
  }

  let {
    text = $bindable(),
    header,
    details,
    projects,
    current = "",
    hint,
    save_label,
    sheet_options,
    onsave,
  }: Props = $props();

  // Two rows of three, the last cell is "All projects".
  const PROJECT_BUTTONS = 5;
  const DOUBLE_TAP_MS = 1000;

  let field: HTMLTextAreaElement;
  let picking = $state(false);
  let saving = false;
  let saved_at = -Infinity;
  let problem = $state("");
  const empty = $derived(!text.trim());

  function start(element: HTMLTextAreaElement) {
    field = element;
    element.focus();
    element.setSelectionRange(element.value.length, element.value.length);
  }

  async function save(project: string) {
    if (saving) return;
    field.focus();
    if (empty) {
      // The second half of a double tap finds the field its first half just cleared.
      if (performance.now() - saved_at < DOUBLE_TAP_MS) return;
      problem = "Write the idea first.";
      return;
    }
    saving = true;
    try {
      await onsave(project);
      problem = "";
      saved_at = performance.now();
    } catch (error) {
      problem =
        error instanceof TooLong ? error.message : "Couldn't save. Your text is still here, try again.";
    } finally {
      saving = false;
    }
  }
</script>

<div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
  {@render header()}

  <textarea
    {@attach start}
    bind:value={text}
    oninput={() => (problem = "")}
    class="mx-auto block min-h-20 w-full max-w-2xl flex-1 resize-none px-5 pt-2 pb-4 text-[1.375rem] leading-[1.45] caret-primary outline-none short:text-lg"
    aria-label="Idea"
    placeholder="What's the idea?"
  ></textarea>
  {@render details?.()}

  <Toast />
  <!-- Buttons here must not take focus from the text: that would close the phone's keyboard on every save. -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    role="group"
    aria-label="Save"
    class="shrink-0 border-t border-foreground/8 bg-background-light pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] short:pt-2 short:pb-2"
    onmousedown={(event) => event.preventDefault()}
  >
    <div class="mx-auto max-w-2xl px-4">
      <p
        role={problem ? "alert" : undefined}
        class={["mb-2 text-ui", problem ? "text-error" : "text-foreground/80 short:hidden"]}
      >
        {problem || hint}
      </p>
      <div class="mb-3 grid grid-cols-3 gap-2 short:mb-2">
        {#each projects.slice(0, PROJECT_BUTTONS) as project (project)}
          <button
            type="button"
            aria-pressed={current ? project === current : undefined}
            class="flex h-12 items-center justify-center rounded-lg bg-background-lightest px-2 text-center text-sm leading-[1.2] font-medium transition-opacity active:opacity-70 aria-pressed:bg-foreground aria-pressed:text-background"
            onclick={() => save(project)}
          >
            <span class="line-clamp-2 wrap-anywhere">{project}</span>
          </button>
        {/each}
        <button
          type="button"
          class="h-12 rounded-lg px-2 text-sm leading-[1.2] font-medium ring-1 ring-foreground/36 transition-opacity ring-inset active:opacity-70"
          onclick={() => (picking = true)}
        >
          {ideas.projects.length ? "All projects" : "Add a project"}
        </button>
      </div>
      <Button variant={empty ? "secondary" : "primary"} class="min-h-12 w-full" onclick={() => save(current)}>
        {save_label}
      </Button>
    </div>
  </div>
</div>

{#if picking}
  <ProjectSheet
    title="Save to"
    projects={ideas.projects}
    options={sheet_options}
    selected={current || undefined}
    creatable
    onpick={(project) => save(project ?? "")}
    onclose={() => (picking = false)}
  />
{/if}
