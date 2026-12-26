import type { Idea } from "./db";
import { ideas } from "./ideas.svelte";
import { nav } from "./nav.svelte";
import { toasts } from "./toast.svelte";
import { read_unsaved, write_unsaved } from "./unsaved";

/** Changed texts that are not in the database yet, by idea, so a second edit never replaces a first that failed to save. */
export class Edits {
  private readonly texts = this.read();

  get(id: string): string | undefined {
    return this.texts.get(id);
  }

  all(): [id: string, text: string][] {
    return [...this.texts];
  }

  /** An emptied text is not kept: the idea falls back to what is saved. */
  set(id: string, text: string): void {
    this.texts.delete(id);
    if (text.trim()) this.texts.set(id, text);
    this.write();
  }

  drop(id: string): void {
    if (this.texts.delete(id)) this.write();
  }

  private read(): Map<string, string> {
    try {
      return new Map(JSON.parse(read_unsaved("quno.edits")) as [string, string][]);
    } catch {
      return new Map();
    }
  }

  private write(): void {
    write_unsaved("quno.edits", this.texts.size ? JSON.stringify([...this.texts]) : "");
  }
}

export const edits = new Edits();

export async function save_edit(id: string, text: string, project: string): Promise<void> {
  await ideas.edit(id, text, project);
  // The idea may have been opened again and typed in while this was saving.
  if (edits.get(id) === text) edits.drop(id);
}

export function show_saved(before: Idea): void {
  toasts.show("Changes saved", {
    label: "Undo",
    run: () => ideas.restore(before).catch(() => toasts.error("Couldn't undo. Your changes are still saved.")),
  });
}

/** Leaving the edit screen saves it. */
export async function leave_edit(before: Idea, text: string, project = before.project): Promise<void> {
  const { id } = before;
  if (!text.trim()) {
    edits.drop(id);
    toasts.show("An idea can't be empty, so the old text is kept");
    return;
  }
  if (text.trim() === before.text && project === before.project) {
    edits.drop(id);
    return;
  }
  edits.set(id, text);
  try {
    await save_edit(id, text, project);
  } catch {
    toasts.error("Couldn't save your changes", { label: "Keep editing", run: () => resume_edit(id) });
    return;
  }
  const { page } = nav;
  if (page.name !== "edit" || page.id !== id) show_saved(before);
}

/** Closing the app counts as leaving too: saves what it cut short, and tries again what failed before. */
export async function save_left_edits(): Promise<void> {
  if (!ideas.readable) return;
  for (const [id, text] of edits.all()) {
    const idea = ideas.find(id);
    if (idea) await leave_edit(idea, text);
    else edits.drop(id);
  }
}

/** Opens an idea with its unsaved text. */
function resume_edit(id: string): void {
  if (nav.page.name === "write") nav.open({ name: "list" });
  nav.open({ name: "edit", id });
}
