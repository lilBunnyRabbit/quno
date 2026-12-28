import type { Idea } from "./db";
import { draft } from "./draft.svelte";
import { ideas, TooLong, type Edit } from "./ideas.svelte";
import { nav } from "./nav.svelte";
import { toasts, type ToastAction } from "./toast.svelte";
import { add_shared } from "./shared";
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

export async function save_edit(seen: Idea, text: string, project: string): Promise<Edit> {
  const done = await ideas.edit(seen, text, project);
  // The idea may have been opened again and typed in while this was saving.
  if (edits.get(seen.id) === text) edits.drop(seen.id);
  return done;
}

type Outcome = "same" | "emptied" | Edit | { failed: string };

const is_open = (id: string): boolean => nav.page.name === "edit" && nav.page.id === id;

async function settle(before: Idea, text: string, project = before.project): Promise<Outcome> {
  const { id } = before;
  if (!text.trim() || (text.trim() === before.text && project === before.project)) {
    edits.drop(id);
    return text.trim() ? "same" : "emptied";
  }
  edits.set(id, text);
  try {
    return await save_edit(before, text, project);
  } catch (error) {
    return { failed: error instanceof TooLong ? error.message : "Couldn't save your changes" };
  }
}

const undo = (done: Edit[]): ToastAction => ({
  label: "Undo",
  run: async () => {
    try {
      for (const { before, after } of done) await ideas.edit(after, before.text, before.project, before.updated);
    } catch {
      toasts.error("Couldn't undo. Your changes are still saved.");
    }
  },
});

export function show_saved(...done: Edit[]): void {
  toasts.show(done.length === 1 ? "Changes saved" : `Changes to ${done.length} ideas saved`, undo(done));
}

function show_failed(id: string, reason: string): void {
  toasts.error(reason, { label: "Keep editing", run: () => resume_edit(id) });
}

/** Leaving the edit screen saves it. */
export async function leave_edit(before: Idea, text: string, project?: string): Promise<void> {
  const outcome = await settle(before, text, project);
  if (outcome === "same") return;
  if (outcome === "emptied") toasts.show("An idea can't be empty, so the old text is kept");
  else if ("failed" in outcome) show_failed(before.id, outcome.failed);
  else if (!is_open(before.id)) show_saved(outcome);
}

/** The edit screen was left during a delete that then failed, so its text still has to be saved. */
export async function leave_failed_delete(before: Idea, text: string): Promise<void> {
  const outcome = await settle(before, text);
  if (typeof outcome === "string") toasts.error("Couldn't delete the idea");
  else if ("failed" in outcome) show_failed(before.id, outcome.failed);
  else toasts.error("Couldn't delete the idea. Changes saved.", undo([outcome]));
}

/** Brings a deleted idea back, together with text that was typed but not saved before the delete. */
export async function undo_delete(idea: Idea, typed?: string): Promise<void> {
  if (typed !== undefined) edits.set(idea.id, typed);
  await ideas.bring_back(idea);
  if (typed === undefined) return;
  const outcome = await settle(idea, typed);
  if (typeof outcome === "object" && "failed" in outcome) show_failed(idea.id, outcome.failed);
}

/** Closing the app counts as leaving too: saves what it cut short, and tries again what failed before. */
export async function save_left_edits(): Promise<void> {
  if (!ideas.readable) return;
  const saved: Edit[] = [];
  let failed: [id: string, reason: string] | undefined;
  let moved = false;
  for (const id of edits.ids()) {
    const idea = ideas.find(id);
    const text = edits.get(id);
    // An idea opened since the start saves itself when it is left.
    if (text === undefined || is_open(id)) continue;
    if (!idea) {
      // Deleted on another device before this text could be saved.
      draft.set(add_shared(draft.text, text.trim()));
      edits.drop(id);
      moved = true;
      continue;
    }
    const outcome = await settle(idea, text);
    if (typeof outcome === "string") continue;
    if ("failed" in outcome) failed = [id, outcome.failed];
    else if (!is_open(id)) saved.push(outcome);
  }
  // Said first, because it is not repeated: a failed save is tried again and reported at the next start.
  if (moved) toasts.error("An idea with unsaved changes was deleted on another device. Your text is on the write screen.");
  else if (failed) show_failed(...failed);
  else if (saved.length) show_saved(...saved);
}

/** Opens an idea with its unsaved text. */
function resume_edit(id: string): void {
  if (nav.page.name === "write") nav.open({ name: "list" });
  nav.open({ name: "edit", id });
}
