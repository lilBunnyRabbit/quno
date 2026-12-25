import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Idea } from "./db";
import { Edits, edits, leave_edit } from "./edits";
import { ideas } from "./ideas.svelte";
import { toasts } from "./toast.svelte";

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
    expect(new Edits().last()).toBeUndefined();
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
    expect(reopened.last()).toEqual([other.id, "other, edited"]);
  });

  test("does not drop what was typed after the idea was opened again", async () => {
    const saving = leave_edit(idea, "new text");
    edits.set(idea.id, "new text and more");
    await saving;
    expect(edits.get(idea.id)).toBe("new text and more");
  });
});
