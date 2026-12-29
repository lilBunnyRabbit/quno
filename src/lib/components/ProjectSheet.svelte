<script lang="ts" module>
  export interface SheetOption {
    label: string;
    value: string | null;
    note?: string;
  }
</script>

<script lang="ts">
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import MagnifyingGlassIcon from "phosphor-svelte/lib/MagnifyingGlassIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import XIcon from "phosphor-svelte/lib/XIcon";
  import { untrack } from "svelte";
  import { MAX_PROJECT } from "$lib/api";
  import { count_ideas } from "$lib/format";
  import { clean_name, find_project, search_projects, type Project } from "$lib/projects";
  import Button from "./Button.svelte";

  interface Props {
    title: string;
    /** Without it the sheet has only the options, and no search. */
    projects?: readonly Project[];
    /** Choices that are not projects, shown above the list until a search starts. */
    options?: readonly SheetOption[];
    selected?: string | null;
    /** Offers to create a name that does not exist, and opens ready to type. */
    creatable?: boolean;
    onpick: (project: string | null) => void;
    onclose: () => void;
  }

  const { title, projects: current, options = [], selected, creatable = false, onpick, onclose }: Props = $props();

  // Read once: ideas that arrive from the server must not move a row under the finger.
  const projects = untrack(() => current ?? []);

  let dialog: HTMLDialogElement;
  let restore_caret: (() => void) | undefined;
  let query = $state("");
  const name = $derived(clean_name(query));
  const found = $derived(search_projects(projects, name));
  const exact = $derived(find_project(projects, name));
  const too_long = $derived(name.length > MAX_PROJECT);
  const can_create = $derived(creatable && name !== "" && !exact && !too_long);

  function open(element: HTMLDialogElement) {
    dialog = element;
    const field = document.activeElement;
    if (field instanceof HTMLTextAreaElement) {
      // A closed dialog gives the focus back, but Chrome then puts the caret at the start of the text.
      const { selectionStart, selectionEnd, scrollTop } = field;
      restore_caret = () => {
        if (document.activeElement !== field) return;
        field.setSelectionRange(selectionStart, selectionEnd);
        field.scrollTop = scrollTop;
      };
    }
    element.showModal();
  }

  function pick(project: string | null) {
    dialog.close();
    onpick(project);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (exact) pick(exact.name);
    else if (can_create && !found.length) pick(name);
    else (document.activeElement as HTMLElement | null)?.blur();
  }
</script>

{#snippet row(label: string, value: string | null, note?: string)}
  <li class="border-t border-foreground/8 first:border-t-0">
    <button
      type="button"
      class="flex min-h-13 w-full items-center gap-3 px-4 py-2.5 text-left -outline-offset-2 active:bg-foreground/8"
      aria-current={value === selected ? "true" : undefined}
      onclick={() => pick(value)}
    >
      <span class="min-w-0 flex-1 wrap-anywhere">{label}</span>
      {#if note}<span class="shrink-0 text-ui text-foreground/80">{note}</span>{/if}
      {#if value === selected}<CheckIcon class="size-5 shrink-0 text-primary" weight="bold" />{/if}
    </button>
  </li>
{/snippet}

<dialog
  {@attach open}
  aria-labelledby="sheet-title"
  class={[
    "mx-auto mt-auto mb-0 w-full max-w-2xl animate-sheet-in flex-col overflow-hidden rounded-t-2xl bg-background-lighter text-foreground backdrop:bg-background-darkest/60 open:flex",
    current ? "h-[min(85dvh,38rem)] max-h-none" : "max-h-[85dvh]",
  ]}
  onclose={() => {
    restore_caret?.();
    onclose();
  }}
  onclick={(event) => {
    if (event.target === dialog) dialog.close();
  }}
>
  <div class="flex items-center pt-2 pr-1 pl-4">
    <h2 id="sheet-title" class="flex-1 font-semibold">{title}</h2>
    <Button variant="quiet" aria-label="Close" onclick={() => dialog.close()}>
      <XIcon class="size-5" weight="bold" />
    </Button>
  </div>

  {#if current}
    <form class="relative px-4 pt-1 pb-3" onsubmit={submit}>
      <MagnifyingGlassIcon class="pointer-events-none absolute top-4.5 left-7.5 size-5 text-foreground/65" weight="bold" />
      <!-- svelte-ignore a11y_autofocus -->
      <input
        bind:value={query}
        autofocus={creatable}
        class="h-12 w-full rounded-lg bg-background-darker pr-3.5 pl-11 caret-primary ring-1 ring-foreground/36 outline-none ring-inset focus:ring-2 focus:ring-cottontail"
        type="text"
        enterkeyhint="done"
        autocomplete="off"
        aria-label={creatable ? "Find or add a project" : "Find a project"}
        placeholder={creatable ? "Find or add a project" : "Find a project"}
      />
    </form>
  {/if}

  <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-foreground/8">
    <ul class="pb-[env(safe-area-inset-bottom)]">
      {#if !name}
        {#each options as option (option.value)}
          {@render row(option.label, option.value, option.note)}
        {/each}
      {/if}
      {#each found as project (project.name)}
        {@render row(project.name, project.name, count_ideas(project.count))}
      {:else}
        {#if name || !options.length}
          <li class="px-4 py-4 text-pretty text-foreground/80">
            {#if creatable && too_long}
              A project name can have at most {MAX_PROJECT} characters. This one has {name.length}.
            {:else}
              {name ? "No project has that name." : "No projects yet. Type a name to add the first one."}
            {/if}
          </li>
        {/if}
      {/each}
    </ul>
  </div>

  {#if can_create}
    <div class="border-t border-foreground/8 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      <Button variant="primary" class="min-h-12 w-full" onclick={() => pick(name)}>
        <PlusIcon class="size-5 shrink-0" weight="bold" />
        <span class="truncate">Save to new project “{name}”</span>
      </Button>
    </div>
  {/if}
</dialog>
