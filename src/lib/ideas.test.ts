import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { IdeaStore } from "./ideas.svelte";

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
    await store.edit(old.id, "one, edited", "webos");
    expect(store.projects.map(({ name }) => name)).toEqual(["webos", "life", "harepin"]);
    await store.edit(old.id, "one, edited", "harepin");
    expect(store.projects.map(({ name }) => name)).toEqual(["harepin", "life"]);
    expect((await reopened()).find(old.id)).toMatchObject({ text: "one, edited", created: old.created });
  });

  test("saving an edit without changes does not count as an update", async () => {
    const store = await reopened();
    const old = await store.add("one", "webos");
    await store.add("two", "harepin");
    await store.edit(old.id, "one", "webos");
    expect(store.projects[0].name).toBe("harepin");
  });

  test("a deleted idea can be brought back in its place", async () => {
    const store = await reopened();
    const first = await store.add("first", "webos");
    await store.add("second", "");
    await store.remove(first.id);
    expect((await reopened()).list).toHaveLength(1);
    await store.restore(first);
    expect((await reopened()).list.map(({ text }) => text)).toEqual(["second", "first"]);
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
    await expect(store.add("two", "")).rejects.toThrow("full");
    expect(store.list.map(({ text }) => text)).toEqual(["one"]);
  });

  test("storage that cannot open is reported, not shown as empty", async () => {
    vi.spyOn(indexedDB, "open").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect((await reopened()).readable).toBe(false);
  });
});
