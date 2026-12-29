import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import type { Fields, Idea } from "../src/lib/api";
import { change_ideas, read_waiting } from "../src/lib/db";
import { edits, keep_typed, leave_edit, save_left_edits, set_state, undo_delete } from "../src/lib/edits";
import { IdeaStore, ideas } from "../src/lib/ideas.svelte";
import { Sync } from "../src/lib/sync.svelte";
import { toasts } from "../src/lib/toast.svelte";
import { agent_sets, ORIGIN, reset, server, TOKEN } from "./test_server";

type Mode = "online" | "offline" | "answer lost";

/** One device: its own storage, cookie and connection. `use` makes it the one that the app's code runs on. */
class Phone {
  readonly storage = new IDBFactory();
  cookie = "";
  mode: Mode = "online";
  /** Bodies of the requests that reached the server. */
  readonly sent: string[] = [];
  /** Runs once, after the server answered the next request and before the app gets the answer. */
  before_answer?: () => Promise<unknown>;
  sync: Sync;

  constructor(public ideas = new IdeaStore()) {
    this.sync = new Sync(ideas);
  }

  async use(): Promise<this> {
    phone = this;
    globalThis.indexedDB = this.storage;
    await this.ideas.load();
    return this;
  }

  /** The app was closed and is opened again. */
  async reopen(): Promise<void> {
    this.ideas = new IdeaStore();
    this.sync = new Sync(this.ideas);
    await this.use();
  }

  async fetch(path: string, { method, body }: RequestInit): Promise<Response> {
    if (this.mode === "offline") throw new TypeError("Failed to fetch");
    const response = await server.fetch(`${ORIGIN}${path}`, { method, body: body as string, headers: { origin: ORIGIN, cookie: this.cookie } });
    if (body) this.sent.push(body as string);
    const cookie = response.headers.get("set-cookie");
    if (cookie) this.cookie = cookie.split(";")[0];
    const before_answer = this.before_answer;
    this.before_answer = undefined;
    await before_answer?.();
    if (this.mode === "answer lost" && method === "POST") throw new TypeError("Failed to fetch");
    return response as unknown as Response;
  }

  texts(): string[] {
    return this.ideas.list.map(({ text }) => text);
  }
}

let phone: Phone;

const rows = async (): Promise<Record<string, unknown>[]> => {
  const { DB } = await server.getWorker().getEnv();
  return (await DB.prepare("SELECT * FROM ideas ORDER BY seq").all()).results;
};

async function logged_in(ideas?: IdeaStore): Promise<Phone> {
  const phone = await new Phone(ideas).use();
  expect(await phone.sync.log_in(TOKEN)).toBe("");
  return phone;
}

/** Skips the app's own limits, as an older or broken version of it could. */
const force = (id: string, fields: Fields) => change_ideas([id], (stored) => stored && { idea: { ...stored, ...fields }, fields });

beforeEach(async () => {
  await reset();
  let last: Promise<unknown> = Promise.resolve();
  vi.stubGlobal("navigator", {
    locks: { request: (_: string, action: () => Promise<unknown>) => (last = last.then(action)) },
  });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => phone.fetch(path, init));
}, 60_000);

afterAll(() => server.close());

test("an idea saved offline is sent after the app was closed, and reaches another device", async () => {
  const one = await logged_in();
  one.mode = "offline";
  await one.ideas.add("first", "webos");
  await one.sync.run();
  expect(one.sync).toMatchObject({ waiting: 1, login: "in", problem: "Can't reach the server." });
  expect(one.sync.only_here).toHaveLength(1);

  await one.reopen();
  one.mode = "online";
  await one.sync.run();
  expect(one.sync).toMatchObject({ waiting: 0, problem: "" });
  expect(one.sync.only_here).toEqual([]);

  const two = await logged_in();
  expect(two.ideas.list).toEqual(one.ideas.list);
  expect(two.ideas.list).toMatchObject([{ text: "first", project: "webos", state: "new", revision: 1 }]);
});

test("a change whose answer was lost arrives once", async () => {
  const one = await logged_in();
  const { id } = await one.ideas.add("first", "");
  await one.ideas.set_state([id], "in_progress");
  one.mode = "answer lost";
  await one.sync.run();
  expect(await rows()).toMatchObject([{ state: "in_progress", revision: 2 }]);
  expect(one.sync.waiting).toBe(2);

  await agent_sets(id, "done", "shipped");
  one.mode = "online";
  await one.sync.run();
  expect(one.sync.waiting).toBe(0);
  expect(await rows()).toMatchObject([{ state: "done", revision: 3 }]);
  expect(one.ideas.list).toMatchObject([{ text: "first", state: "done", note: "shipped", state_by: "agent" }]);
});

test("a text edited here and a state changed on the server both survive", async () => {
  const one = await logged_in();
  const idea = await one.ideas.add("first", "webos");
  await one.sync.run();
  await agent_sets(idea.id, "done", "shipped");
  await one.ideas.edit(idea, "second", "webos");
  await one.sync.run();
  const both = { text: "second", project: "webos", state: "done", note: "shipped", state_by: "agent", revision: 2 };
  expect(one.ideas.list).toMatchObject([both]);
  expect(await rows()).toMatchObject([both]);
});

test("a state changed here and a text edited elsewhere both survive", async () => {
  const one = await logged_in();
  const idea = await one.ideas.add("first", "webos");
  await one.sync.run();
  const two = await logged_in();
  await two.ideas.edit(two.ideas.list[0], "second", "webos");
  await two.sync.run();

  await one.use();
  await one.ideas.set_state([idea.id], "in_progress");
  await one.sync.run();
  const both = { text: "second", state: "in_progress", state_by: "owner" };
  expect(one.ideas.list).toMatchObject([both]);
  expect(await rows()).toMatchObject([both]);
});

test("Undo brings a deleted idea back before and after the delete was sent", async () => {
  const one = await logged_in();
  const { id } = await one.ideas.add("first", "webos");
  await one.sync.run();

  await one.ideas.bring_back((await one.ideas.remove(id))!);
  await one.sync.run();
  expect(await rows()).toMatchObject([{ deleted_at: null }]);

  const removed = await one.ideas.remove(id);
  await one.sync.run();
  expect(await rows()).toMatchObject([{ deleted_at: expect.any(Number) }]);
  expect(one.texts()).toEqual([]);
  await one.ideas.bring_back(removed!);
  await one.sync.run();
  expect(await rows()).toMatchObject([{ text: "first", project: "webos", deleted_at: null }]);
  expect(one.texts()).toEqual(["first"]);
});

test("an idea undone before it was sent stays gone everywhere", async () => {
  const one = await logged_in();
  const { id } = await one.ideas.add("first", "");
  await one.ideas.remove(id);
  await one.sync.run();
  expect(one.texts()).toEqual([]);
  expect(one.sync.waiting).toBe(0);
  expect((await logged_in()).texts()).toEqual([]);
});

test("changes made while a run waits for the server are kept and sent", async () => {
  const one = await logged_in();
  const idea = await one.ideas.add("first", "");
  one.before_answer = async () => {
    await one.ideas.edit(idea, "second", "");
    one.before_answer = async () => {
      await one.ideas.set_state([idea.id], "in_progress");
      await one.ideas.add("another", "");
    };
  };
  await one.sync.run();
  await one.sync.run();
  expect(one.sync.waiting).toBe(0);
  expect(one.ideas.list).toMatchObject([{ text: "another" }, { text: "second", state: "in_progress" }]);
  expect(await rows()).toHaveLength(2);
});

test("a change made while the server's answer is on its way is not undone by it", async () => {
  const one = await logged_in();
  const idea = await one.ideas.add("first", "");
  await one.sync.run();
  await agent_sets(idea.id, "done", "shipped");
  one.before_answer = async () => {
    await one.ideas.edit(idea, "second", "");
    one.mode = "offline";
  };
  await one.sync.run();
  expect(one.ideas.list).toMatchObject([{ text: "second", state: "done", note: "shipped" }]);
  expect(one.sync.waiting).toBe(1);

  await one.ideas.remove(idea.id);
  await agent_sets(idea.id, "new", "again");
  one.mode = "online";
  await one.sync.run();
  expect(one.texts()).toEqual([]);
});

test("a logged out device keeps its changes and sends them after login", async () => {
  const one = await new Phone().use();
  await one.ideas.add("first", "");
  await one.sync.run();
  expect(one.sync).toMatchObject({ login: "out", waiting: 1 });

  expect(await one.sync.log_in("wrong")).toBe("This token is wrong.");
  expect(await one.sync.log_in(` ${TOKEN}\n`)).toBe("");
  expect(one.sync).toMatchObject({ login: "in", waiting: 0 });
  expect(await rows()).toHaveLength(1);

  expect(await one.sync.log_out()).toBe("");
  await one.ideas.add("second", "");
  await one.sync.run();
  expect(one.sync).toMatchObject({ login: "out", waiting: 1 });
  expect(one.texts()).toEqual(["second", "first"]);
  expect(await rows()).toHaveLength(1);
});

test("a logout everywhere ends the login of another device, and both keep their changes", async () => {
  const one = await logged_in();
  const two = await logged_in();
  await two.ideas.add("second", "");
  await one.use();
  one.mode = "offline";
  await one.ideas.add("first", "");
  expect(await one.sync.log_out_everywhere()).toBe("Can't reach the server. You are still logged in.");
  expect(one.sync.login).toBe("in");

  one.mode = "online";
  expect(await one.sync.log_out_everywhere()).toBe("");
  await one.sync.run();
  expect(one.sync).toMatchObject({ login: "out", waiting: 1 });
  expect(one.texts()).toEqual(["first"]);
  expect(await one.sync.log_in(TOKEN)).toBe("");
  expect(one.sync).toMatchObject({ login: "in", waiting: 0 });

  await two.use();
  expect(two.sync.login).toBe("in");
  await two.sync.run();
  expect(two.sync).toMatchObject({ login: "out", waiting: 1 });
  expect(two.texts()).toEqual(["second"]);
  expect(await two.sync.log_in(TOKEN)).toBe("");
  expect(two.sync).toMatchObject({ login: "in", waiting: 0 });
  expect(two.texts().sort()).toEqual(["first", "second"]);
});

test("a logout everywhere from a device that is no longer logged in says that it did nothing", async () => {
  const one = await logged_in();
  const two = await logged_in();
  await one.use();
  one.cookie = "";
  expect(await one.sync.log_out_everywhere()).toContain("Others may still be logged in");
  expect(one.sync.login).toBe("out");
  await two.use();
  await two.sync.run();
  expect(two.sync.login).toBe("in");
});

test("login says what went wrong", async () => {
  const one = await new Phone().use();
  one.mode = "offline";
  expect(await one.sync.log_in(TOKEN)).toContain("Can't reach the server.");
  one.mode = "online";
  const answers: string[] = [];
  for (let attempt = 0; attempt < 12; attempt++) answers.push(await one.sync.log_in("wrong"));
  expect(answers).toContain("Too many attempts. Wait a minute, then try again.");
  one.mode = "offline";
  expect(await one.sync.log_out()).toContain("still logged in");
});

test("two devices end up the same, over more than one page", async () => {
  const one = await logged_in();
  for (let count = 0; count < 130; count++) await one.ideas.add(`idea ${count}`, count % 2 ? "webos" : "");
  await one.sync.run();
  const two = await logged_in();
  const [first, second, third] = two.ideas.list;
  await two.ideas.edit(first, "changed there", "life");
  await two.ideas.remove(second.id);
  await one.use();
  await one.ideas.set_state([first.id, third.id], "in_progress");
  await one.ideas.add("offline", "Webos");
  await one.sync.run();
  await two.use();
  await two.sync.run();
  await one.use();
  await one.sync.run();
  expect(one.ideas.list).toHaveLength(130);
  const by_id = (store: IdeaStore) => new Map(store.list.map((idea) => [idea.id, idea]));
  expect(by_id(one.ideas)).toEqual(by_id(two.ideas));
  expect(one.ideas.find(first.id)).toMatchObject({ text: "changed there", project: "life", state: "in_progress" });
});

test("a project takes the server's spelling", async () => {
  const one = await logged_in();
  await one.ideas.add("first", "webos");
  await one.sync.run();
  const two = await new Phone().use();
  await two.ideas.add("second", "WebOS");
  await two.sync.log_in(TOKEN);
  expect(two.ideas.projects).toMatchObject([{ name: "webos", count: 2 }]);
});

test("a refused change is kept with its reason and does not block the others", async () => {
  const one = await logged_in();
  const bad = await one.ideas.add("bad", "");
  await one.sync.run();
  const others: string[] = [];
  for (let count = 0; count < 5; count++) others.push((await one.ideas.add(`good ${count}`, "")).id);
  await force(bad.id, { text: "x".repeat(50_001) });
  await one.ideas.set_state([bad.id, others[0]], "in_progress");
  await one.sync.run();

  expect(one.sync.waiting).toBe(0);
  expect(one.sync.refused).toMatchObject([{ idea: { id: bad.id }, reason: "text must be text of 1 to 50000 characters." }]);
  const stored = await rows();
  expect(stored).toHaveLength(6);
  expect(stored.find(({ id }) => id === bad.id)).toMatchObject({ text: "bad", state: "in_progress" });

  await agent_sets(bad.id, "done", "shipped");
  await one.sync.run();
  expect(one.ideas.find(bad.id)).toMatchObject({ text: "x".repeat(50_001), state: "done" });
  await one.sync.retry();
  expect(one.sync.refused).toHaveLength(1);

  await one.ideas.edit(one.ideas.find(bad.id)!, "short", "");
  await one.sync.run();
  expect(one.sync.refused).toEqual([]);
  expect((await rows()).find(({ id }) => id === bad.id)).toMatchObject({ text: "short", state: "done" });
});

test("an idea whose first change was refused arrives whole once it is corrected", async () => {
  const one = await logged_in();
  const { id, created } = await one.ideas.add("first", "webos");
  await force(id, { created: -1 });
  await force(id, { project: "p".repeat(81) });
  await one.ideas.set_state([id], "in_progress");
  await one.sync.run();
  expect(one.sync.refused).toHaveLength(1);
  expect(one.sync.refused[0].reason).not.toContain("first change");
  expect(one.sync.only_here).toHaveLength(1);

  await force(id, { project: "life", created });
  await one.sync.run();
  await one.sync.retry();
  expect(one.sync.refused).toEqual([]);
  expect(await read_waiting()).toEqual([]);
  expect(await rows()).toMatchObject([{ text: "first", project: "life", state: "in_progress", created }]);
});

test("an open idea that was not typed in does not overwrite newer text", async () => {
  const one = await logged_in(ideas);
  const opened = await one.ideas.add("old", "webos");
  await one.sync.run();
  const two = await logged_in();
  await two.ideas.edit(two.ideas.list[0], "newer", "webos");
  await two.sync.run();
  await one.use();
  await one.sync.run();

  await leave_edit(opened, "old");
  expect(await read_waiting()).toEqual([]);
  expect(one.texts()).toEqual(["newer"]);

  await one.ideas.edit(opened, "old", "life");
  await one.sync.run();
  expect(await rows()).toMatchObject([{ text: "newer", project: "life" }]);
  expect(edits.ids()).toEqual([]);
});

test("text typed into an idea that was deleted elsewhere brings the idea back", async () => {
  const one = await logged_in();
  const opened = await one.ideas.add("old", "webos");
  await one.sync.run();
  const two = await logged_in();
  await two.ideas.remove(opened.id);
  await two.sync.run();
  await one.use();
  await one.sync.run();
  expect(one.texts()).toEqual([]);
  await one.ideas.edit(opened, "typed", "webos");
  await one.sync.run();
  expect(one.texts()).toEqual(["typed"]);
  expect(await rows()).toMatchObject([{ text: "typed", deleted_at: null }]);
});

test("text saved before the device hears of a delete elsewhere brings the idea back", async () => {
  const one = await logged_in();
  const opened = await one.ideas.add("old", "webos");
  await one.sync.run();
  const two = await logged_in();
  await two.ideas.remove(opened.id);
  await two.sync.run();
  await one.use();
  await one.ideas.edit(opened, "typed offline", "webos");
  await one.sync.run();
  expect(one.texts()).toEqual(["typed offline"]);
  expect(await rows()).toMatchObject([{ text: "typed offline", deleted_at: null }]);
});

test("Undo of an edit returns to the text that arrived while the idea was open", async () => {
  const one = await logged_in();
  const opened = await one.ideas.add("old", "webos");
  await one.sync.run();
  const two = await logged_in();
  await two.ideas.edit(two.ideas.list[0], "newer", "webos");
  await two.sync.run();
  await one.use();
  await one.sync.run();
  const { before, after } = await one.ideas.edit(opened, "typed", "webos");
  await one.ideas.undo_edit({ before, after });
  await one.sync.run();
  expect(await rows()).toMatchObject([{ text: "newer" }]);
});

test("a second window shows what the first one received", async () => {
  const one = await logged_in();
  const window = new IdeaStore();
  await window.load();
  const two = await logged_in();
  await two.ideas.add("from two", "");
  await two.sync.run();
  await one.use();
  await one.sync.run();
  await new Sync(window).run();
  expect(window.list).toEqual(one.ideas.list);
  expect(window.list).toHaveLength(1);
});

test("a login clears the message of the run before it", async () => {
  const one = await new Phone().use();
  await one.sync.run();
  let problem: string | undefined;
  one.before_answer = async () => {
    one.before_answer = async () => (problem = one.sync.problem);
  };
  await one.sync.log_in(TOKEN);
  expect(problem).toBe("");
});

/** The app's own store on one device and a second device, both with the same idea. */
async function two_with(text: string, project: string) {
  const one = await logged_in(ideas);
  const idea = await one.ideas.add(text, project);
  await one.sync.run();
  const two = await logged_in();
  await one.use();
  /** Something the second device does, up to where the first one has received it. */
  const elsewhere = async (action: (store: IdeaStore, idea: Idea) => Promise<unknown>) => {
    await two.use();
    await two.sync.run();
    await action(two.ideas, two.ideas.find(idea.id)!);
    await two.sync.run();
    await one.use();
    await one.sync.run();
  };
  /** Both devices and the server agree on the idea. */
  const everywhere = async (expected: Partial<Idea>) => {
    await one.sync.run();
    expect(one.ideas.find(idea.id)).toMatchObject(expected);
    expect(await rows()).toMatchObject([expected]);
    await two.use();
    await two.sync.run();
    expect(two.ideas.find(idea.id)).toMatchObject(expected);
    await one.use();
  };
  return { one, idea, elsewhere, everywhere };
}

const NOT_UNDONE = "Not undone, there are newer changes";

test("text typed and taken back does not overwrite newer text at the next start", async () => {
  const { idea, elsewhere, everywhere } = await two_with("old", "webos");
  keep_typed(idea, "oldx");
  keep_typed(idea, "old");
  await elsewhere((store, there) => store.edit(there, "newer", "webos"));
  await save_left_edits();
  await everywhere({ text: "newer" });
});

test("a failed move of an idea that was not typed in does not overwrite newer text at the next start", async () => {
  const { idea, elsewhere, everywhere } = await two_with("old", "webos");
  const put = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  await leave_edit(idea, "old", "life");
  expect(toasts.current).toMatchObject({ error: true });
  put.mockRestore();
  await elsewhere((store, there) => store.edit(there, "newer", "webos"));
  await save_left_edits();
  await everywhere({ text: "newer", project: "webos" });
});

test("Undo of an edit leaves newer text from another device alone and says so", async () => {
  const { one, idea, elsewhere, everywhere } = await two_with("old", "webos");
  await leave_edit(idea, "typed here");
  const undo = toasts.current!.action!;
  await one.sync.run();
  await elsewhere((store, there) => store.edit(there, "newer", "webos"));
  await undo.run();
  await everywhere({ text: "newer", project: "webos" });
  expect(toasts.current?.text).toBe(NOT_UNDONE);
});

test("Undo of an edit takes back only the field that has nothing newer", async () => {
  const { one, idea, elsewhere, everywhere } = await two_with("old", "webos");
  await leave_edit(idea, "typed here", "life");
  const undo = toasts.current!.action!;
  await one.sync.run();
  await elsewhere((store, there) => store.edit(there, "newer", "life"));
  await undo.run();
  await everywhere({ text: "newer", project: "webos" });
  expect(toasts.current?.text).toBe("Undone, but newer changes are kept");
});

test("Undo of an edit that brought a deleted idea back keeps the idea and says so", async () => {
  const { one, idea, elsewhere, everywhere } = await two_with("old", "webos");
  await elsewhere((store) => store.remove(idea.id));
  await one.sync.run();
  expect(one.texts()).toEqual([]);
  await leave_edit(idea, "typed here");
  await toasts.current!.action!.run();
  await everywhere({ text: "old" });
  expect(toasts.current?.text).toBe("Undone. The idea was deleted on another device, but it stays here now.");
});

test("Undo of an edit does not bring back an idea that was deleted elsewhere since", async () => {
  const { one, idea, elsewhere } = await two_with("old", "webos");
  await leave_edit(idea, "typed here");
  const undo = toasts.current!.action!;
  await one.sync.run();
  await elsewhere((store) => store.remove(idea.id));
  await undo.run();
  await one.sync.run();
  expect(one.texts()).toEqual([]);
  expect(await rows()).toMatchObject([{ deleted_at: expect.any(Number) }]);
  expect(toasts.current?.text).toBe(NOT_UNDONE);
});

test("Undo of a mixed selection leaves the idea alone that changed again since, and says so", async () => {
  const { one, idea, elsewhere } = await two_with("first", "webos");
  const second = await one.ideas.add("second", "");
  const third = await one.ideas.add("third", "");
  await one.ideas.set_state([second.id], "dropped");
  await set_state([idea.id, second.id, third.id], "in_progress");
  const undo = toasts.current!.action!;
  await one.sync.run();
  await elsewhere((store) => store.set_state([idea.id], "done"));
  // The same state again, but it is the agent's now.
  await agent_sets(third.id, "in_progress", "started");
  await one.sync.run();
  await undo.run();
  await one.sync.run();
  const by_text = new Map((await rows()).map((row) => [row.text, row.state]));
  expect(by_text).toEqual(new Map([["first", "done"], ["second", "dropped"], ["third", "in_progress"]]));
  expect(new Map(one.ideas.list.map(({ text, state }) => [text, state]))).toEqual(by_text);
  expect(toasts.current?.text).toBe("Undone, but newer changes are kept");
});

test("a state set offline on several ideas reaches a second device", async () => {
  const { one, idea } = await two_with("first", "webos");
  const second = await one.ideas.add("second", "");
  await one.sync.run();
  one.mode = "offline";
  await set_state([idea.id, second.id], "dropped");
  await one.sync.run();
  expect(one.sync.waiting).toBe(2);
  expect(await rows()).toMatchObject([{ state: "new" }, { state: "new" }]);
  await one.reopen();
  one.mode = "online";
  await one.sync.run();
  const two = await logged_in();
  expect(two.ideas.list).toMatchObject([
    { text: "second", state: "dropped", state_by: "owner" },
    { text: "first", state: "dropped", state_by: "owner" },
  ]);
});

test("the owner's state wins over a newer one on the server, and the agent's note stays", async () => {
  const { one, idea, everywhere } = await two_with("first", "webos");
  one.mode = "offline";
  await set_state([idea.id], "dropped");
  await agent_sets(idea.id, "done", "shipped");
  one.mode = "online";
  await everywhere({ state: "dropped", state_by: "owner", note: "shipped" });
});

test("Undo of a new idea leaves it when another device changed it", async () => {
  const { one, idea, elsewhere, everywhere } = await two_with("old", "webos");
  await elsewhere((store, there) => store.edit(there, "newer", "webos"));
  expect(await one.ideas.undo_add(idea)).toBe(false);
  await everywhere({ text: "newer" });
});

test("a batch too slow for the connection is sent in smaller ones", async () => {
  const one = await logged_in();
  for (let count = 0; count < 8; count++) await one.ideas.add(`idea ${count}`, "");
  const sizes: number[] = [];
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    const size = init.body ? JSON.parse(init.body as string).changes.length : 0;
    sizes.push(size);
    if (size > 2) throw new DOMException("slow", "TimeoutError");
    return phone.fetch(path, init);
  });
  await one.sync.run();
  await one.sync.run();
  await one.sync.run();
  expect(sizes).toEqual([8, 4, 2, 2, 2, 2, 0]);
  expect(await rows()).toHaveLength(8);
});

test("Undo of a delete keeps what another device changed", async () => {
  const { one, idea, elsewhere, everywhere } = await two_with("old", "webos");
  const removed = await one.ideas.remove(idea.id);
  await elsewhere(async (store) => {
    await store.bring_back({ ...idea });
    await store.edit(store.find(idea.id)!, "newer", "life");
  });
  await undo_delete(removed!);
  await everywhere({ text: "newer", project: "life" });
});
