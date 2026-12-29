import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { MAX_PROJECT, MAX_TEXT } from "./api";
import { read_waiting } from "./db";
import { IdeaStore, TooLong } from "./ideas.svelte";
import { ideas_in } from "./states";

let now = 0;

async function reopened(): Promise<IdeaStore> {
  const store = new IdeaStore();
  await store.load();
  return store;
}

beforeEach(() => {
  vi.restoreAllMocks();
  globalThis.indexedDB = new IDBFactory();
  now = 1000;
  vi.spyOn(Date, "now").mockImplementation(() => now++);
});

describe("IdeaStore", () => {
  test("keeps ideas between visits, newest first", async () => {
    const store = await reopened();
    await store.add("  first  ", "");
    await store.add("second", "webos");
    expect((await reopened()).list.map(({ text, project }) => [text, project])).toEqual([
      ["second", "webos"],
      ["first", ""],
    ]);
  });

  test("files a name typed in another case under the existing project", async () => {
    const store = await reopened();
    await store.add("one", "webos");
    expect((await store.add("two", " Webos ")).project).toBe("webos");
    expect(store.projects.map(({ name, count }) => [name, count])).toEqual([["webos", 2]]);
  });

  test("matches existing projects even when saving before the list was read", async () => {
    await (await reopened()).add("one", "webos");
    expect((await new IdeaStore().add("two", "Webos")).project).toBe("webos");
  });

  test("editing or moving an idea makes its project the last updated", async () => {
    const store = await reopened();
    const old = await store.add("one", "webos");
    await store.add("two", "harepin");
    await store.add("three", "life");
    await store.edit(store.find(old.id)!, "one, edited", "webos");
    expect(store.projects.map(({ name }) => name)).toEqual(["webos", "life", "harepin"]);
    await store.edit(store.find(old.id)!, "one, edited", "harepin");
    expect(store.projects.map(({ name }) => name)).toEqual(["harepin", "life"]);
    expect((await reopened()).find(old.id)).toMatchObject({ text: "one, edited", created: old.created });
  });

  test("saving an edit without changes does not count as an update", async () => {
    const store = await reopened();
    const old = await store.add("one", "webos");
    await store.add("two", "harepin");
    await store.edit(store.find(old.id)!, "one", "webos");
    expect(store.projects[0].name).toBe("harepin");
  });

  test("a deleted idea can be brought back in its place", async () => {
    const store = await reopened();
    const first = await store.add("first", "webos");
    await store.add("second", "");
    expect(await store.remove(first.id)).toEqual(first);
    expect((await reopened()).list).toHaveLength(1);
    await store.bring_back(first);
    expect((await reopened()).list.map(({ text }) => text)).toEqual(["second", "first"]);
  });

  test("ideas in another state leave the new ones and can come back", async () => {
    const store = await reopened();
    const one = await store.add("one", "webos");
    const two = await store.add("two", "webos");
    await store.set_state([one.id, two.id], "in_progress");
    expect(ideas_in(store.list, "new")).toEqual([]);
    expect(ideas_in((await reopened()).list, "in_progress")).toMatchObject([
      { text: "two", state: "in_progress", state_by: "owner", state_at: expect.any(Number) },
      { text: "one", state: "in_progress" },
    ]);
    await store.set_state([one.id], "new");
    expect(ideas_in(store.list, "new").map(({ id }) => id)).toEqual([one.id]);
    expect(ideas_in((await reopened()).list, "new")).toEqual(ideas_in(store.list, "new"));
  });

  test("marking does not count as an update, and a project without new ideas stays", async () => {
    const store = await reopened();
    const one = await store.add("one", "webos");
    await store.add("two", "harepin");
    const before = store.projects;
    await store.set_state([one.id], "in_progress");
    expect(store.projects).toEqual(before);
    await store.set_state([one.id], "new");
    expect(store.projects).toEqual(before);
  });

  test("editing an idea, and undoing that, keeps its state", async () => {
    const store = await reopened();
    const one = await store.add("one", "webos");
    await store.set_state([one.id], "in_progress");
    const marked = store.find(one.id)!;
    const { before, after } = await store.edit(one, "one, edited", "life");
    expect((await reopened()).find(one.id)).toEqual({ ...marked, text: "one, edited", project: "life", updated: after.updated });
    expect(await store.undo_edit({ before, after })).toEqual({ undone: 2, total: 2 });
    expect((await reopened()).find(one.id)).toEqual(marked);
  });

  test("a deleted idea comes back in its state", async () => {
    const store = await reopened();
    const one = await store.add("one", "");
    await store.set_state([one.id], "in_progress");
    const marked = store.find(one.id)!;
    await store.bring_back((await store.remove(one.id))!);
    expect((await reopened()).list).toEqual([marked]);
  });

  test("marking keeps an edit made in another window and leaves deleted ideas deleted", async () => {
    const store = await reopened();
    const one = await store.add("one", "");
    const two = await store.add("two", "");
    const other = await reopened();
    await other.edit(one, "one, edited", "");
    await other.remove(two.id);
    await store.set_state([one.id, two.id], "in_progress");
    expect((await reopened()).list).toMatchObject([{ text: "one, edited", state: "in_progress" }]);
  });

  test("each change waits to be sent with only the changed fields", async () => {
    const store = await reopened();
    const one = await store.add("one", "webos");
    await store.set_state([one.id], "in_progress");
    const { after } = await store.edit(one, "two", "webos");
    await store.edit(after, "two", "life");
    await store.remove(one.id);
    await store.bring_back(one);
    const at = expect.any(Number);
    expect((await read_waiting()).map(({ change: { change_id, id, ...fields } }) => fields)).toEqual([
      { text: "one", project: "webos", created: at, updated: at },
      { state: "in_progress" },
      { text: "two", updated: at, deleted: false },
      { project: "life", updated: at },
      { deleted: true },
      { deleted: false },
    ]);
  });

  test("a change that cannot be stored to send is not made at all", async () => {
    const store = await reopened();
    const one = await store.add("one", "");
    vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await expect(store.edit(one, "two", "")).rejects.toThrow();
    await expect(store.remove(one.id)).rejects.toThrow();
    await expect(store.add("three", "")).rejects.toThrow();
    expect((await reopened()).list).toEqual([one]);
    expect(await read_waiting()).toHaveLength(1);
  });

  test("refuses what the server would refuse, and says why", async () => {
    const store = await reopened();
    const one = await store.add("x".repeat(MAX_TEXT), "p".repeat(MAX_PROJECT));
    await expect(store.add("x".repeat(MAX_TEXT + 1), "")).rejects.toThrow("50,001 characters, at most 50,000");
    await expect(store.edit(one, one.text, "p".repeat(MAX_PROJECT + 1))).rejects.toThrow(TooLong);
    expect((await reopened()).list).toEqual([one]);
  });

  test("marking the new ones leaves a state that arrived meanwhile, and Undo touches only what was marked", async () => {
    const store = await reopened();
    const one = await store.add("one", "");
    const two = await store.add("two", "");
    await store.set_state([two.id], "done");
    const before = await store.set_state([one.id, two.id], "in_progress", "new");
    expect(before.map(({ id }) => id)).toEqual([one.id]);
    expect(await store.undo_state(before, "in_progress")).toEqual({ undone: 1, total: 1 });
    expect((await reopened()).list).toMatchObject([{ text: "two", state: "done" }, { text: "one", state: "new" }]);
  });

  test("an action that another window was first with brings the list up to date", async () => {
    const store = await reopened();
    const one = await store.add("one", "");
    const two = await store.add("two", "");
    await store.set_state([two.id], "done");
    const other = await reopened();
    await other.remove(one.id);
    await other.set_state([two.id], "new");
    expect(await store.undo_add(one)).toBe(true);
    expect(store.list).toEqual(other.list);
    await other.set_state([two.id], "done");
    expect(await store.set_state([two.id], "done")).toEqual([]);
    expect(store.list).toEqual(other.list);
  });

  test("a failed marking marks nothing", async () => {
    const store = await reopened();
    const one = await store.add("one", "");
    const two = await store.add("two", "");
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put")
      .mockImplementationOnce(put)
      .mockImplementationOnce(() => {
        throw new DOMException("full", "QuotaExceededError");
      });
    await expect(store.set_state([one.id, two.id], "in_progress")).rejects.toThrow();
    expect(ideas_in(store.list, "in_progress")).toEqual([]);
    expect(ideas_in((await reopened()).list, "in_progress")).toEqual([]);
  });

  test("a save does not reorder the write screen's projects, entering it does", async () => {
    const store = await reopened();
    await store.add("one", "webos");
    await store.add("two", "harepin");
    store.refresh_recent();
    await store.add("three", "webos");
    await store.add("four", "new");
    expect(store.recent).toEqual(["harepin", "webos"]);
    store.refresh_recent();
    expect(store.recent).toEqual(["new", "webos", "harepin"]);
  });

  test("a failed save rejects and leaves the list alone", async () => {
    const store = await reopened();
    await store.add("one", "");
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await expect(store.add("two", "")).rejects.toThrow();
    expect(store.list.map(({ text }) => text)).toEqual(["one"]);
  });

  test("storage that cannot open is reported, not shown as empty", async () => {
    vi.spyOn(indexedDB, "open").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect((await reopened()).readable).toBe(false);
  });
});
