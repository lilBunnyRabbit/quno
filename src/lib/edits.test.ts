import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Idea } from "./db";
import { MAX_TEXT } from "./api";
import { draft } from "./draft.svelte";
import { Edits, edits, leave_edit, save_left_edits, set_state, show_saved, still_new, undo_delete } from "./edits";
import { ideas } from "./ideas.svelte";
import { nav } from "./nav.svelte";
import { toasts } from "./toast.svelte";

const real_put = IDBObjectStore.prototype.put;
let idea: Idea;

beforeEach(async () => {
  vi.restoreAllMocks();
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  globalThis.indexedDB = new IDBFactory();
  for (const id of edits.ids()) edits.drop(id);
  toasts.hide();
  await ideas.load();
  idea = await ideas.add("old text", "webos");
});

const fail_saves = () =>
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });

describe("leaving an edit", () => {
  test("saves the text in the same project, and Undo brings the old text back", async () => {
    edits.set(idea.id, "new text");
    await leave_edit(idea, "new text");
    expect(ideas.find(idea.id)).toMatchObject({ text: "new text", project: "webos" });
    expect(edits.get(idea.id)).toBeUndefined();
    expect(toasts.current).toMatchObject({ text: "Changes saved", error: false });
    await toasts.current?.action?.run();
    expect(ideas.find(idea.id)).toEqual(idea);
  });

  test("says nothing when nothing changed", async () => {
    await leave_edit(idea, "old text ");
    expect(ideas.find(idea.id)).toEqual(idea);
    expect(toasts.current).toBeNull();
  });

  test("keeps the old idea when the text was emptied, and says so", async () => {
    edits.set(idea.id, "  ");
    await leave_edit(idea, "  ");
    expect(ideas.find(idea.id)).toEqual(idea);
    expect(new Edits().ids()).toEqual([]);
    expect(toasts.current?.text).toContain("can't be empty");
  });

  test("a failed save keeps the text through a reload, also when another edit follows", async () => {
    const other = await ideas.add("other", "");
    fail_saves();
    await leave_edit(idea, "new text");
    expect(toasts.current).toMatchObject({ error: true, action: { label: "Keep editing" } });
    edits.set(other.id, "other, edited");
    const reopened = new Edits();
    expect(reopened.get(idea.id)).toBe("new text");
    expect(reopened.get(other.id)).toBe("other, edited");
  });

  test("the next start saves every edit that was cut short", async () => {
    const other = await ideas.add("other", "");
    edits.set(idea.id, "new text");
    edits.set(other.id, "other, edited");
    await save_left_edits();
    expect(ideas.find(idea.id)?.text).toBe("new text");
    expect(ideas.find(other.id)?.text).toBe("other, edited");
    expect(edits.ids()).toEqual([]);
    expect(toasts.current?.text).toBe("Changes to 2 ideas saved");
    await toasts.current?.action?.run();
    expect(ideas.find(idea.id)).toEqual(idea);
    expect(ideas.find(other.id)).toEqual(other);
  });

  test("the next start moves unsaved text of an idea deleted elsewhere into the draft, keeps both, and says so", async () => {
    draft.set("my draft");
    edits.set("gone", "typed text");
    edits.set(idea.id, "x".repeat(MAX_TEXT + 1));
    await save_left_edits();
    expect(draft.text).toBe("my draft\n\ntyped text");
    expect(edits.ids()).toEqual([idea.id]);
    expect(toasts.current?.text).toBe(
      "An idea with unsaved changes was deleted on another device. Your text is on the write screen.",
    );
    await save_left_edits();
    expect(draft.text).toBe("my draft\n\ntyped text");
    draft.set("");
  });

  test("a failure at the next start is not hidden by a later edit that saved", async () => {
    const other = await ideas.add("other", "");
    edits.set(idea.id, "new text");
    edits.set(other.id, "other, edited");
    vi.spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(real_put)
      .mockImplementationOnce(() => {
        throw new DOMException("full", "QuotaExceededError");
      });
    await save_left_edits();
    expect(toasts.current).toMatchObject({ error: true, action: { label: "Keep editing" } });
    expect(edits.ids()).toEqual([idea.id]);
    expect(ideas.find(other.id)?.text).toBe("other, edited");
  });

  test("the next start leaves an idea alone that is open for editing", async () => {
    edits.set(idea.id, "still typing");
    nav.page = { name: "edit", id: idea.id };
    await save_left_edits();
    nav.page = { name: "write" };
    expect(ideas.find(idea.id)).toEqual(idea);
    expect(edits.get(idea.id)).toBe("still typing");
  });

  test("does not drop what was typed after the idea was opened again", async () => {
    const saving = leave_edit(idea, "new text");
    edits.set(idea.id, "new text and more");
    await saving;
    expect(edits.get(idea.id)).toBe("new text and more");
  });

  test("a text that is too long stays unsaved and says why", async () => {
    const long = "x".repeat(MAX_TEXT + 1);
    await leave_edit(idea, long);
    expect(ideas.find(idea.id)).toEqual(idea);
    expect(edits.get(idea.id)).toBe(long);
    expect(toasts.current).toMatchObject({ text: expect.stringContaining("at most 50,000"), error: true });
  });

  test("Keep editing puts the text in the draft when the idea is gone by then", async () => {
    fail_saves();
    await leave_edit(idea, "typed");
    vi.restoreAllMocks();
    await ideas.remove(idea.id);
    await toasts.current?.action?.run();
    expect(draft.text).toBe("typed");
    expect(edits.ids()).toEqual([]);
    expect(toasts.current?.text).toContain("deleted on another device");
    draft.set("");
  });

  test("an edit without a change offers no Undo", () => {
    show_saved({ before: idea, after: idea });
    expect(toasts.current).toEqual({ text: "Nothing changed", action: undefined, error: false });
  });

  test("Undo of a delete brings back text that was not saved yet", async () => {
    const removed = await ideas.remove(idea.id);
    await undo_delete(removed!, "typed");
    expect(ideas.find(idea.id)).toMatchObject({ text: "typed", project: "webos" });
    expect(edits.ids()).toEqual([]);
  });
});

describe("setting states", () => {
  const states = (...of: Idea[]) => of.map(({ id }) => ideas.find(id)?.state);

  test("Undo gives each idea its own earlier state back", async () => {
    const two = await ideas.add("two", "");
    const three = await ideas.add("three", "");
    await ideas.set_state([two.id], "dropped");
    await ideas.set_state([three.id], "done");
    await set_state([idea.id, two.id, three.id], "done");
    expect(toasts.current).toMatchObject({ text: "2 ideas now", state: "done" });
    const undo = toasts.current!.action!;
    toasts.hide();
    await undo.run();
    expect(states(idea, two, three)).toEqual(["new", "dropped", "done"]);
    expect(toasts.current).toBeNull();
  });

  test("after an export only the ideas still in New are asked about and change", async () => {
    const two = await ideas.add("two", "");
    const three = await ideas.add("three", "");
    await ideas.set_state([two.id], "done");
    const exported = [idea, ideas.find(two.id)!, three];
    // Changed while the share sheet was open.
    await ideas.set_state([three.id], "dropped");
    expect(still_new(exported)).toEqual([idea]);
    await set_state(exported.map(({ id }) => id), "in_progress", "new");
    expect(states(idea, two, three)).toEqual(["in_progress", "done", "dropped"]);
    expect(still_new(exported)).toEqual([]);
    await toasts.current?.action?.run();
    expect(states(idea, two, three)).toEqual(["new", "done", "dropped"]);
  });

  test("a failure changes nothing and offers no Undo", async () => {
    fail_saves();
    expect(await set_state([idea.id], "done")).toBe(false);
    expect(states(idea)).toEqual(["new"]);
    expect(toasts.current).toMatchObject({ error: true, action: undefined });
  });

  test("text that is being typed stays, and saves next to the new state", async () => {
    edits.set(idea.id, "still typing");
    await set_state([idea.id], "done");
    expect(edits.get(idea.id)).toBe("still typing");
    await leave_edit(idea, "still typing");
    expect(ideas.find(idea.id)).toMatchObject({ text: "still typing", state: "done" });
  });

  test("saving without an edit right after keeps the Undo of the state", async () => {
    await set_state([idea.id], "done");
    show_saved({ before: idea, after: idea });
    await toasts.current?.action?.run();
    expect(states(idea)).toEqual(["new"]);
  });
});
