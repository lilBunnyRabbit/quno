import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { DB_NAME } from "./db";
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

  test("sent ideas leave the new ones and can come back", async () => {
    const store = await reopened();
    const one = await store.add("one", "webos");
    const two = await store.add("two", "webos");
    await store.set_sent([one.id, two.id], 50);
    expect(store.in_view(false)).toEqual([]);
    expect((await reopened()).in_view(true).map(({ text, sent }) => [text, sent])).toEqual([
      ["two", 50],
      ["one", 50],
    ]);
    await store.set_sent([one.id]);
    expect(store.in_view(false)).toEqual([one]);
    expect((await reopened()).in_view(false)).toEqual([one]);
  });

  test("marking does not count as an update, and a project with only sent ideas stays", async () => {
    const store = await reopened();
    const one = await store.add("one", "webos");
    await store.add("two", "harepin");
    const before = store.projects;
    await store.set_sent([one.id], 50);
    expect(store.projects).toEqual(before);
    await store.set_sent([one.id]);
    expect(store.projects).toEqual(before);
  });

  test("editing a sent idea, and undoing that, keeps it sent", async () => {
    const store = await reopened();
    const one = await store.add("one", "webos");
    await store.set_sent([one.id], 50);
    await store.edit(one.id, "one, edited", "life");
    expect((await reopened()).find(one.id)).toMatchObject({ text: "one, edited", project: "life", sent: 50 });
    await store.restore(one);
    expect((await reopened()).find(one.id)).toEqual({ ...one, sent: 50 });
  });

  test("a deleted sent idea comes back as sent", async () => {
    const store = await reopened();
    const one = await store.add("one", "");
    await store.set_sent([one.id], 50);
    const sent = store.find(one.id)!;
    await store.remove(one.id);
    await store.restore(sent);
    expect((await reopened()).list).toEqual([sent]);
  });

  test("marking keeps an edit made in another window and leaves deleted ideas deleted", async () => {
    const store = await reopened();
    const one = await store.add("one", "");
    const two = await store.add("two", "");
    const other = await reopened();
    await other.edit(one.id, "one, edited", "");
    await other.remove(two.id);
    await store.set_sent([one.id, two.id], 50);
    expect((await reopened()).list).toMatchObject([{ text: "one, edited", sent: 50 }]);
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
    await expect(store.set_sent([one.id, two.id], 50)).rejects.toThrow();
    expect(store.in_view(true)).toEqual([]);
    expect((await reopened()).in_view(true)).toEqual([]);
  });

  test("ideas saved by 0.1.0 load unchanged and count as new", async () => {
    const old = [
      { id: "b", text: "Rain\n\non the lap", project: "harepin", created: 20, updated: 30 },
      { id: "a", text: "loose", project: "", created: 10, updated: 10 },
    ];
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("ideas", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
    });
    const transaction = db.transaction("ideas", "readwrite");
    for (const idea of old) transaction.objectStore("ideas").put(idea);
    await new Promise((resolve) => (transaction.oncomplete = resolve));
    db.close();
    const store = await reopened();
    expect(store.list).toStrictEqual(old);
    expect(store.in_view(false)).toStrictEqual(old);
    expect(store.in_view(true)).toEqual([]);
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
