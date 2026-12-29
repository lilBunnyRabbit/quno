import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, test } from "vitest";
import { agent_sets, ORIGIN, reset, server, TOKEN, workers } from "./test_server";

interface CallOptions {
  body?: unknown;
  cookie?: string;
  headers?: Record<string, string>;
}

const call = (method: string, path: string, { body, cookie, headers }: CallOptions = {}) =>
  server.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { origin: ORIGIN, ...(cookie && { cookie }), ...headers },
    body: typeof body === "string" || body === undefined ? body : JSON.stringify(body),
  });

let session: string;

const log_in = async (): Promise<string> => {
  const response = await call("POST", "/api/login", { body: { token: TOKEN } });
  expect(response.status).toBe(200);
  return response.headers.get("set-cookie")!.split(";")[0];
};

const send = (...changes: object[]) =>
  call("POST", "/api/changes", { cookie: session, body: { changes: changes.map((change) => ({ change_id: randomUUID(), ...change })) } });

const save = async (...changes: object[]) => expect((await send(...changes)).status).toBe(200);

const read = async (since = 0): Promise<{ ideas: Record<string, unknown>[]; seq: number; more: boolean }> => {
  const response = await call("GET", `/api/changes?since=${since}`, { cookie: session });
  expect(response.status).toBe(200);
  return (await response.json()) as Awaited<ReturnType<typeof read>>;
};

const hide = (body: unknown) => call("POST", "/api/hidden", { cookie: session, body });

const set_hidden = async (project: string, hidden: boolean): Promise<unknown> => {
  const response = await hide({ project, hidden });
  expect(response.status).toBe(200);
  return response.json();
};

const read_hidden = async (): Promise<unknown> => (await call("GET", "/api/hidden", { cookie: session })).json();

beforeEach(async () => {
  await reset();
  session = await log_in();
}, 60_000);

afterAll(() => server.close());

test("an unknown address answers 404 JSON that is never stored", async () => {
  for (const [method, path] of [["GET", "/api/nothing"], ["GET", "/api/login"], ["DELETE", "/api/changes"]]) {
    const response = await call(method, path);
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  }
});

test("login sets a locked down cookie and stores only its hash", async () => {
  const response = await call("POST", "/api/login", { body: { token: TOKEN } });
  const cookie = response.headers.get("set-cookie")!;
  expect(cookie).toMatch(/^__Host-session=[0-9a-f]{64}; HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=34560000$/);
  expect(response.headers.get("cache-control")).toBe("no-store");

  const { DB } = await server.getWorker().getEnv();
  const { results } = await DB.prepare("SELECT * FROM sessions").all();
  expect(results).toHaveLength(2);
  expect(JSON.stringify(results)).not.toContain(cookie.split(/[=;]/)[1]);
});

test("a wrong token does not log in, and attempts run out", async () => {
  for (const body of [{ token: "wrong" }, { token: "" }, {}, []]) {
    expect((await call("POST", "/api/login", { body })).status).toBe(401);
  }
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 12; attempt++) statuses.push((await call("POST", "/api/login", { body: { token: TOKEN } })).status);
  expect(statuses).toContain(429);
});

test("nobody can log in while the secret is not set", async () => {
  await server.update({ workers: workers("") });
  for (const token of ["", "undefined", TOKEN]) {
    expect((await call("POST", "/api/login", { body: { token } })).status).toBe(401);
  }
});

test("protected routes need a session that is still logged in", async () => {
  const logged_out = await log_in();
  expect((await call("POST", "/api/logout", { cookie: logged_out })).status).toBe(200);

  for (const [method, path] of [["GET", "/api/changes"], ["POST", "/api/changes"], ["GET", "/api/hidden"], ["POST", "/api/hidden"], ["POST", "/api/logout"]]) {
    for (const cookie of [undefined, `__Host-session=${"0".repeat(64)}`, "__Host-session=x", logged_out]) {
      const response = await call(method, path, { cookie, body: method === "POST" ? "{}" : undefined });
      expect(response.status, `${method} ${path} ${cookie}`).toBe(401);
      expect(await response.json()).toMatchObject({ error: { code: "unauthorized" } });
    }
  }
  expect((await read()).ideas).toEqual([]);
});

test("writes from another origin are refused", async () => {
  for (const path of ["/api/login", "/api/logout", "/api/changes", "/api/hidden"]) {
    for (const origin of ["https://crumb.test", "null", ""]) {
      expect((await call("POST", path, { cookie: session, body: "{}", headers: { origin } })).status).toBe(403);
    }
  }
});

test("a first change fills in what it leaves out", async () => {
  await save({ id: "a", text: "one" });
  const { ideas, seq, more } = await read();
  expect(ideas).toEqual([
    {
      id: "a",
      text: "one",
      project: "",
      created: expect.any(Number),
      updated: expect.any(Number),
      state: "new",
      note: "",
      state_by: null,
      state_at: null,
      revision: 1,
      deleted_at: null,
      seq: 1,
    },
  ]);
  expect({ seq, more }).toEqual({ seq: 1, more: false });
});

test("a text edited on the phone and a state changed elsewhere both survive", async () => {
  await save({ id: "a", text: "one", project: "webos", created: 1, updated: 1 });
  await agent_sets("a", "done", "shipped");
  await save({ id: "a", text: "two", updated: 2 });
  expect((await read()).ideas).toMatchObject([
    { text: "two", project: "webos", created: 1, updated: 2, state: "done", note: "shipped", state_by: "agent", revision: 2 },
  ]);
});

test("the owner's state wins, keeps the note and raises the revision", async () => {
  await save({ id: "a", text: "one" });
  await agent_sets("a", "done", "shipped");
  await save({ id: "a", state: "in_progress" });
  const [idea] = (await read()).ideas;
  expect(idea).toMatchObject({ state: "in_progress", note: "shipped", state_by: "owner", revision: 3 });
  expect(idea.state_at).toBeGreaterThan(5);

  await save({ id: "a", state: "in_progress" });
  expect((await read()).ideas).toMatchObject([{ state: "in_progress", revision: 4 }]);
});

test("a deleted idea is reported to other devices, and Undo brings it back", async () => {
  await save({ id: "a", text: "one" }, { id: "b", text: "two" });
  const { seq } = await read();

  await save({ id: "a", deleted: true });
  const deleted = await read(seq);
  expect(deleted.ideas).toMatchObject([{ id: "a", text: "one", deleted_at: expect.any(Number) }]);

  await save({ id: "a", deleted: false });
  expect((await read(deleted.seq)).ideas).toMatchObject([{ id: "a", text: "one", deleted_at: null }]);
});

test("a change sent twice is applied once", async () => {
  const first = { change_id: "c1", id: "a", text: "one", state: "in_progress" };
  await save(first, first);
  await save(first);
  expect((await read()).ideas).toMatchObject([{ seq: 1, revision: 1 }]);

  await agent_sets("a", "done", "shipped");
  await save({ change_id: "c2", id: "a", text: "two" });
  await save(first);
  expect((await read()).ideas).toMatchObject([{ text: "two", state: "done", state_by: "agent", revision: 2, seq: 3 }]);
});

test("a wrong phone clock does not change the order", async () => {
  await save({ id: "future", text: "one", created: 9e12, updated: 9e12 });
  await save({ id: "past", text: "two", created: 1, updated: 1 });
  await save({ id: "now", text: "three" });
  expect((await read()).ideas.map(({ id }) => id)).toEqual(["future", "past", "now"]);
});

test("pages skip and repeat nothing", async () => {
  const ids = Array.from({ length: 200 }, (_, index) => `idea-${index}`);
  await save(...ids.slice(0, 100).map((id) => ({ id, text: id })));
  await save(...ids.slice(100).map((id) => ({ id, text: id })));

  const first = await read();
  const second = await read(first.seq);
  expect([first.more, second.more]).toEqual([true, false]);
  expect([...first.ideas, ...second.ideas].map(({ id }) => id)).toEqual(ids);
  expect(await read(second.seq)).toEqual({ ideas: [], seq: second.seq, more: false });
});

test("names that differ only in case or spacing stay one project", async () => {
  await save({ id: "a", text: "one", project: "webos" }, { id: "b", text: "two", project: " Webos " });
  await save({ id: "c", text: "three", project: "ČRTA" }, { id: "d", text: "four" });
  await save({ id: "d", project: "črta" }, { id: "a", deleted: true }, { id: "b", deleted: true });
  await save({ id: "e", text: "five", project: "WEBOS" }, { id: "c", project: "" });
  const projects = Object.fromEntries((await read()).ideas.map(({ id, project }) => [id, project]));
  expect(projects).toEqual({ a: "webos", b: "webos", c: "", d: "ČRTA", e: "webos" });
});

test("one bad change applies none of the request and never quotes the idea", async () => {
  await save({ id: "a", text: "one" });
  const secret = "my secret idea";
  const bad_changes = [
    { id: "unknown", state: "done" },
    { id: "b", text: "" },
    { id: "b", text: "x".repeat(50_001) },
    { id: "b", text: secret, project: "x".repeat(81) },
    { id: "b", text: secret, state: secret },
    { id: "b", text: secret, created: "today" },
    { id: "b", text: secret, deleted: 1 },
    { id: "b", text: secret, [secret]: 1 },
    { id: secret, text: secret },
    { change_id: "", id: "b", text: secret },
    { text: secret },
  ];
  for (const bad of bad_changes) {
    const response = await send({ change_id: "good", id: "a", text: "changed" }, bad);
    expect(response.status).toBe(422);
    expect(await response.text()).not.toContain(secret);
  }
  expect((await read()).ideas).toMatchObject([{ id: "a", text: "one", seq: 1 }]);

  await save({ change_id: "good", id: "a", text: "changed" });
  expect((await read()).ideas).toMatchObject([{ text: "changed" }]);
  expect(JSON.stringify(server.getLogs())).not.toContain(secret);
});

test("requests that are not a list of changes are refused", async () => {
  expect((await call("POST", "/api/changes", { cookie: session, body: "{my idea" })).status).toBe(400);
  const too_many = Array.from({ length: 101 }, (_, index) => ({ change_id: `${index}`, id: `${index}`, text: "x" }));
  for (const body of [[], {}, { changes: [] }, { changes: [null] }, { changes: too_many }]) {
    expect((await call("POST", "/api/changes", { cookie: session, body })).status).toBe(422);
  }
  expect((await call("GET", "/api/changes?since=x", { cookie: session })).status).toBe(400);
});

test("a hidden project is one project in any spelling, and repeating a call is harmless", async () => {
  expect(await read_hidden()).toEqual({ hidden: [] });
  await save({ id: "a", text: "one", project: "Črta" });
  for (const name of ["ČRTA", " črta ", "Črta"]) expect(await set_hidden(name, true)).toEqual({ hidden: ["Črta"] });
  expect(await set_hidden("webos", false)).toEqual({ hidden: ["Črta"] });
  expect(await read_hidden()).toEqual({ hidden: ["Črta"] });
  for (const name of ["črta", "črta"]) expect(await set_hidden(name, false)).toEqual({ hidden: [] });
  expect(await read_hidden()).toEqual({ hidden: [] });
});

test("the ideas without a project can be hidden", async () => {
  await set_hidden("webos", true);
  expect(await set_hidden(" ", true)).toEqual({ hidden: ["", "webos"] });
  expect(await set_hidden("", false)).toEqual({ hidden: ["webos"] });
});

test("a project stays hidden when its last idea leaves", async () => {
  await save({ id: "a", text: "one", project: "webos" });
  await set_hidden("webos", true);
  await save({ id: "a", project: "" });
  expect(await read_hidden()).toEqual({ hidden: ["webos"] });
  await save({ id: "b", text: "two", project: "webos" });
  expect(await read_hidden()).toEqual({ hidden: ["webos"] });
});

test("an invalid request hides nothing and is not quoted", async () => {
  const secret = "my secret project";
  expect((await hide(`{${secret}`)).status).toBe(400);
  const bad_bodies = [
    [],
    {},
    { project: secret },
    { hidden: true },
    { project: null, hidden: true },
    { project: secret, hidden: 1 },
    { project: secret.repeat(5), hidden: true },
    { project: secret, hidden: true, [secret]: 1 },
  ];
  for (const body of bad_bodies) {
    const response = await hide(body);
    expect(response.status).toBe(422);
    expect(await response.text()).not.toContain(secret);
  }
  expect(await read_hidden()).toEqual({ hidden: [] });
  expect((await hide({ project: ` ${"x".repeat(80)} `, hidden: true })).status).toBe(200);
});
