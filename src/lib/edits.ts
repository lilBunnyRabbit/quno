import type { State } from "./api";
import type { Idea } from "./db";
import { draft } from "./draft.svelte";
import { count_ideas } from "./format";
import { ideas, TooLong, type Edit, type Undone } from "./ideas.svelte";
import { nav } from "./nav.svelte";
import { toasts, type ToastAction } from "./toast.svelte";
import { add_shared } from "./shared";
import { ideas_in, VIEW_NAMES } from "./states";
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

  /** False when the storage refused a text, or when another window has written its own there since. */
  are_kept(): boolean {
    const stored = this.read();
    return [...this.texts].every(([id, text]) => stored.get(id) === text);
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

/** Keeps what was typed into an open idea until it is saved. Typing that was taken back must not count as an edit later. */
export function keep_typed(opened: Idea, text: string): void {
  if (text.trim() === opened.text) edits.drop(opened.id);
  else edits.set(opened.id, text);
}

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
  // Text that was not typed must not be saved at the next start, when only the move fails here.
  keep_typed(before, text);
  try {
    return await save_edit(before, text, project);
  } catch (error) {
    return { failed: error instanceof TooLong ? error.message : "Couldn't save your changes" };
  }
}

/** An Undo never overwrites what is newer than the action it takes back, so it can do less than its button promises. */
export function show_undone({ undone, total }: Undone): void {
  if (undone < total) toasts.show(undone ? "Undone, but newer changes are kept" : "Not undone, there are newer changes");
}

const undo = (done: Edit[]): ToastAction => ({
  label: "Undo",
  run: async () => {
    const sum: Undone = { undone: 0, total: 0 };
    try {
      for (const edit of done) {
        const { undone, total } = await ideas.undo_edit(edit);
        sum.undone += undone;
        sum.total += total;
      }
    } catch {
      toasts.error("Couldn't undo. Your changes are still saved.");
      return;
    }
    if (sum.undone === sum.total && done.some(({ revived }) => revived)) {
      toasts.show("Undone. The idea was deleted on another device, but it stays here now.");
    } else {
      show_undone(sum);
    }
  },
});

export function show_saved(...done: Edit[]): void {
  if (done.every(({ before, after }) => before.text === after.text && before.project === after.project)) {
    // The Undo of a state that was set on the same screen stays.
    if (!toasts.current?.action) toasts.show("Nothing changed");
    return;
  }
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

/** For an idea that was deleted on another device before this text could be saved. */
function move_to_draft(id: string, text: string): void {
  draft.set(add_shared(draft.text, text.trim()));
  edits.drop(id);
}

function show_moved(): void {
  toasts.error("An idea with unsaved changes was deleted on another device. Your text is on the write screen.");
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
      move_to_draft(id, text);
      moved = true;
      continue;
    }
    const outcome = await settle(idea, text);
    if (typeof outcome === "string") continue;
    if ("failed" in outcome) failed = [id, outcome.failed];
    else if (!is_open(id)) saved.push(outcome);
  }
  // Said first, because it is not repeated: a failed save is tried again and reported at the next start.
  if (moved) show_moved();
  else if (failed) show_failed(...failed);
  else if (saved.length) show_saved(...saved);
}

/** Of the exported ideas, those that are in New by now. Only these can be marked as in progress. */
export function still_new(exported: readonly Idea[]): Idea[] {
  const ids = new Set(exported.map(({ id }) => id));
  return ideas_in(ideas.list, "new").filter(({ id }) => ids.has(id));
}

/** Sets the state of the ideas, with `from` only of those still in that state. Returns false when it failed. */
export async function set_state(ids: readonly string[], state: State, from?: State): Promise<boolean> {
  let before: Idea[];
  // The second half of a double tap must not press what takes the place of the button, now or when the ideas have moved.
  nav.mark_changed();
  try {
    before = await ideas.set_state(ids, state, from);
  } catch {
    toasts.error("Couldn't change the state. Try again.");
    return false;
  }
  if (!before.length) {
    toasts.show("Nothing changed");
    return true;
  }
  nav.mark_changed();
  toasts.show_state(before.length === 1 ? "Now" : `${count_ideas(before.length)} now`, state, {
    label: "Undo",
    run: async () => {
      try {
        show_undone(await ideas.undo_state(before, state));
      } catch {
        toasts.error(`Couldn't undo. Still in ${VIEW_NAMES[state]}.`);
      }
    },
  });
  return true;
}

/** Opens an idea with its unsaved text. */
function resume_edit(id: string): void {
  const text = edits.get(id);
  if (!ideas.find(id) && text !== undefined) {
    move_to_draft(id, text);
    show_moved();
    return;
  }
  if (nav.page.name === "write") nav.open({ name: "list" });
  nav.open({ name: "edit", id });
}
