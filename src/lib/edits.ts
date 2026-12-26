import type { Idea } from "./db";
import { ideas } from "./ideas.svelte";
import { nav } from "./nav.svelte";
import { toasts, type ToastAction } from "./toast.svelte";
import { read_unsaved, write_unsaved } from "./unsaved";

/** Changed texts that are not in the database yet, by idea, so a second edit never replaces a first that failed to save. */
export class Edits {
  private readonly texts = this.read();

  get(id: string): string | undefined {
    return this.texts.get(id);
  }

  ids(): string[] {
    return [...this.texts.keys()];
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

type Outcome = "same" | "emptied" | "saved" | "failed";

const is_open = (id: string): boolean => nav.page.name === "edit" && nav.page.id === id;

async function settle(before: Idea, text: string, project = before.project): Promise<Outcome> {
  const { id } = before;
  if (!text.trim() || (text.trim() === before.text && project === before.project)) {
    edits.drop(id);
    return text.trim() ? "same" : "emptied";
  }
  edits.set(id, text);
  try {
    await save_edit(id, text, project);
    return "saved";
  } catch {
    return "failed";
  }
}

const undo_to = (before: Idea[]): ToastAction => ({
  label: "Undo",
  run: async () => {
    try {
      for (const idea of before) await ideas.restore(idea);
    } catch {
      toasts.error("Couldn't undo. Your changes are still saved.");
    }
  },
});

export function show_saved(...before: Idea[]): void {
  toasts.show(before.length === 1 ? "Changes saved" : `Changes to ${before.length} ideas saved`, undo_to(before));
}

function show_failed(id: string): void {
  toasts.error("Couldn't save your changes", { label: "Keep editing", run: () => resume_edit(id) });
}

/** Leaving the edit screen saves it. */
export async function leave_edit(before: Idea, text: string, project?: string): Promise<void> {
  const outcome = await settle(before, text, project);
  if (outcome === "emptied") toasts.show("An idea can't be empty, so the old text is kept");
  else if (outcome === "failed") show_failed(before.id);
  else if (outcome === "saved" && !is_open(before.id)) show_saved(before);
}

/** The edit screen was left during a delete that then failed, so its text still has to be saved. */
export async function leave_failed_delete(before: Idea, text: string): Promise<void> {
  const outcome = await settle(before, text);
  if (outcome === "failed") show_failed(before.id);
  else if (outcome === "saved") toasts.error("Couldn't delete the idea. Changes saved.", undo_to([before]));
  else toasts.error("Couldn't delete the idea");
}

/** Closing the app counts as leaving too: saves what it cut short, and tries again what failed before. */
export async function save_left_edits(): Promise<void> {
  if (!ideas.readable) return;
  const saved: Idea[] = [];
  let failed: string | undefined;
  for (const id of edits.ids()) {
    const idea = ideas.find(id);
    const text = edits.get(id);
    if (!idea) edits.drop(id);
    // An idea opened since the start saves itself when it is left.
    if (!idea || text === undefined || is_open(id)) continue;
    const outcome = await settle(idea, text);
    if (outcome === "saved" && !is_open(id)) saved.push(idea);
    if (outcome === "failed") failed = id;
  }
  if (failed) show_failed(failed);
  else if (saved.length) show_saved(...saved);
}

/** Opens an idea with its unsaved text. */
function resume_edit(id: string): void {
  if (nav.page.name === "write") nav.open({ name: "list" });
  nav.open({ name: "edit", id });
}
