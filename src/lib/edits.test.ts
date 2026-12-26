import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Idea } from "./db";
import { Edits, edits, leave_edit, save_left_edits } from "./edits";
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

  test("the next start saves every edit that was cut short and drops those of deleted ideas", async () => {
    const other = await ideas.add("other", "");
    edits.set(idea.id, "new text");
    edits.set(other.id, "other, edited");
    edits.set("gone", "text");
    await save_left_edits();
    expect(ideas.find(idea.id)?.text).toBe("new text");
    expect(ideas.find(other.id)?.text).toBe("other, edited");
    expect(edits.ids()).toEqual([]);
    expect(toasts.current?.text).toBe("Changes to 2 ideas saved");
    await toasts.current?.action?.run();
    expect(ideas.find(idea.id)).toEqual(idea);
    expect(ideas.find(other.id)).toEqual(other);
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
});
