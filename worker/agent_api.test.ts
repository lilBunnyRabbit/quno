import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeEach, expect, test } from "vitest";
import { manage_agents } from "../scripts/agents";
import { MAX_PROJECT, MAX_TEXT, STATES } from "../src/lib/api";
import { MAX_BODY_BYTES, PAGE_SIZE, ROUTES, SHORT_TEXT } from "./agent_input";
import { add_agent, call, log_in, mcp, ORIGIN, reset, run_sql, server, use_tool } from "./test_server";

const NO_IDEA = { status: 404, data: { error: { code: "not_found", message: "There is no idea with this id." } } };

let session: string;
let token: string;

const save = async (...changes: object[]) => {
  const body = { changes: changes.map((change) => ({ change_id: randomUUID(), ...change })) };
  expect((await call("POST", "/api/changes", { cookie: session, body })).status).toBe(200);
};

const set_hidden = async (project: string, hidden: boolean) =>
  expect((await call("POST", "/api/hidden", { cookie: session, body: { project, hidden } })).status).toBe(200);

const synced = async (): Promise<Record<string, unknown>[]> =>
  ((await (await call("GET", "/api/changes?since=0", { cookie: session })).json()) as { ideas: Record<string, unknown>[] }).ideas;

const send = (method: string, path: string, body?: string, headers: Record<string, string> = {}) =>
  server.fetch(`${ORIGIN}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...headers }, body });

async function use(method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> {
  const response = await send(method, path, body === undefined || typeof body === "string" ? body : JSON.stringify(body));
  expect(response.headers.get("cache-control")).toBe("no-store");
  return { status: response.status, data: await response.json() };
}

const read = (path: string) => use("GET", path);
const list = (filter: Record<string, string> = {}) => read(`/agent/ideas?${new URLSearchParams(filter)}`);
const set = (id: string, change: unknown) => use("POST", `/agent/ideas/${id}/state`, change);

beforeEach(async () => {
  await reset();
  session = await log_in();
  token = await add_agent("plugin");
}, 60_000);

afterAll(() => server.close());

test("only the token of an agent opens the routes, before anything else is looked at", async () => {
  const removed = await add_agent("codex");
  await manage_agents(["remove", "codex"], { url: "", server: "quno", folder: "", run_sql });

  for (const authorization of [undefined, "Bearer x", `Bearer ${"0".repeat(64)}`, `Bearer ${removed}`, `Basic ${token}`]) {
    for (const path of ["/agent/projects", "/agent/ideas?state=wrong", "/agent/ideas/a", "/agent/nothing"]) {
      const headers = { cookie: session, origin: "https://crumb.test", ...(authorization && { authorization }) };
      const response = await server.fetch(`${ORIGIN}${path}`, { headers });
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ error: { code: "unauthorized", message: "A valid agent token is needed." } });
    }
    const body = JSON.stringify({ state: "done", revision: 1 });
    const headers = { cookie: session, ...(authorization && { authorization }) };
    expect((await server.fetch(`${ORIGIN}/agent/ideas/a/state`, { method: "POST", headers, body })).status).toBe(401);
  }
  for (const path of ["/api/changes", "/api/hidden"]) expect((await send("GET", path)).status).toBe(401);
});

test("another origin, another method, another address and a large body are refused", async () => {
  await save({ id: "a", text: "one" });
  for (const origin of ["https://crumb.test", "null"]) {
    expect((await send("GET", "/agent/projects", undefined, { origin })).status).toBe(403);
    expect((await send("POST", "/agent/ideas/a/state", '{"state":"done","revision":1}', { origin })).status).toBe(403);
  }
  expect((await send("GET", "/agent/projects", undefined, { origin: ORIGIN })).status).toBe(200);

  for (const [path, { method }] of Object.entries(ROUTES)) {
    for (const other of ["GET", "POST", "PUT", "PATCH", "DELETE"].filter((name) => name !== method)) {
      const response = await send(other, path.replace("{id}", "a"));
      expect(response.status, `${other} ${path}`).toBe(405);
      expect(response.headers.get("allow")).toBe(method);
      expect(await response.json()).toMatchObject({ error: { code: "method_not_allowed" } });
    }
  }
  for (const path of ["/agent/", "/agent/ideas/", "/agent/ideas/a/", "/agent/ideas/a/note", "/agent/projects/x"]) {
    expect(await read(path)).toMatchObject({ status: 404, data: { error: { message: "There is nothing at this address." } } });
  }

  const body = (length: number) => JSON.stringify({ state: "done", revision: 1 }).padEnd(length);
  expect(await set("a", body(MAX_BODY_BYTES + 1))).toMatchObject({ status: 413, data: { error: { code: "too_large" } } });
  expect((await synced())[0]).toMatchObject({ state: "new", revision: 1 });
  expect((await set("a", body(MAX_BODY_BYTES))).status).toBe(200);
});

test("the API and the MCP tools give the same answers", async () => {
  await save(
    { id: "a", text: "Paint the fence", project: "Črta", created: 1 },
    { id: "b", text: "Žaga & more", project: "Črta", created: 3, state: "done" },
    { id: "c", text: "x".repeat(600), created: 2 },
  );
  const same = async (path: string, name: string, args: object = {}) => {
    const { status, data } = await read(path);
    const tool = await use_tool(token, name, args);
    expect(tool, path).toEqual(status === 200 ? { error: "", data } : { error: data.error.message, data: undefined });
    return data;
  };
  await same("/agent/projects", "list_projects");
  await same("/agent/ideas/c", "get_idea", { id: "c" });
  await same("/agent/ideas/x", "get_idea", { id: "x" });
  const filters: [Record<string, string>, string[]][] = [
    [{}, ["b", "c", "a"]],
    [{ project: " ČRTA " }, ["b", "a"]],
    [{ project: "" }, ["c"]],
    [{ project: "nothing" }, []],
    [{ state: "done" }, ["b"]],
    [{ search: "" }, ["b", "c", "a"]],
    [{ search: "žaga &" }, ["b"]],
    [{ project: "črta", state: "new", search: "FENCE paint" }, ["a"]],
  ];
  for (const [filter, ids] of filters) {
    const { ideas } = await same(`/agent/ideas?${new URLSearchParams(filter)}`, "list_ideas", filter);
    expect(ideas.map(({ id }: { id: string }) => id)).toEqual(ids);
  }
  await same("/agent/ideas?cursor=x", "list_ideas", { cursor: "x" });

  const change = { state: "in_progress", revision: 1, note: " looking " };
  expect(await set("a", change)).toEqual({ status: 200, data: { id: "a", state: "in_progress", note: "looking", revision: 2 } });
  expect((await use_tool(token, "set_idea_state", { id: "c", ...change })).data).toEqual({ id: "c", state: "in_progress", note: "looking", revision: 2 });
  const states = (await synced()).filter(({ id }) => id !== "b");
  expect(states).toMatchObject(["a", "c"].map(() => ({ state: "in_progress", note: "looking", state_by: "plugin", revision: 2 })));

  const { status, data } = await set("a", change);
  expect(status).toBe(409);
  expect(data.error).toEqual({ code: "old_revision", message: expect.stringContaining("now in_progress at revision 2") });
  expect((await use_tool(token, "set_idea_state", { id: "a", ...change })).error).toBe(data.error.message);
  expect((await set("a", { state: "done", revision: 2 })).data).toMatchObject({ note: "looking", revision: 3 });
  expect((await set("a", { state: "done", revision: 3, note: "" })).data).toMatchObject({ note: "", revision: 4 });
});

test("pages skip and repeat nothing", async () => {
  await save(...Array.from({ length: 50 }, (_, index) => ({ id: `idea-${index}`, text: "x", created: Math.floor(index / 15) })));
  const found: string[] = [];
  const sizes: number[] = [];
  let cursor: string | undefined;
  do {
    const { data } = await list({ search: "x", ...(cursor && { cursor }) });
    sizes.push(data.ideas.length);
    found.push(...data.ideas.map(({ id }: { id: string }) => id));
    cursor = data.next_cursor;
  } while (cursor);
  expect(sizes).toEqual([20, 20, 10]);
  expect(new Set(found).size).toBe(50);
});

test("hidden, deleted and unknown ideas look the same", async () => {
  await save(
    { id: "shown", text: "one", project: "webos" },
    { id: "hidden", text: "secret", project: "Črta" },
    { id: "loose", text: "secret" },
    { id: "deleted", text: "secret", project: "webos", deleted: true },
  );
  await set_hidden("črta", true);
  await set_hidden("", true);
  const none = { new: 0, in_progress: 0, done: 0, dropped: 0 };
  expect((await read("/agent/projects")).data).toEqual({ projects: [{ project: "webos", ideas: { ...none, new: 1 } }], without_project: none });
  expect((await list()).data.ideas).toMatchObject([{ id: "shown" }]);
  const filters: Record<string, string>[] = [{ project: "Črta" }, { project: "" }, { search: "secret" }];
  for (const filter of filters) expect((await list(filter)).data).toEqual({ ideas: [] });

  const before = await synced();
  for (const id of ["hidden", "loose", "deleted", "unknown", "%E0%A4%A", "'%20OR%201=1", "x".repeat(300)]) {
    expect(await read(`/agent/ideas/${id}`)).toEqual(NO_IDEA);
    for (const revision of [1, 7]) expect(await set(id, { state: "done", revision })).toEqual(NO_IDEA);
  }
  expect(await synced()).toEqual(before);
});

test("wrong input is refused with the field and its rule, and nothing of it is logged", async () => {
  const secret = "my secret note";
  await save({ id: "a", text: secret });
  const good = { state: "done", revision: 1 };
  const wrong: [Promise<{ status: number; data: any }>, string, string][] = [
    [list({ state: "open" }), "state: ", '"in_progress"'],
    [list({ state: "" }), "state: ", '"in_progress"'],
    [list({ search: "x".repeat(201) }), "search: ", "200"],
    [list({ projekt: "webos" }), "projekt", "Unrecognized"],
    [list({ cursor: "1_'" }), "cursor", "next_cursor"],
    [read("/agent/ideas?state=new&state=done"), "state: ", "only once"],
    [read("/agent/projects?state=new"), "state", "Unrecognized"],
    [read("/agent/ideas/a?full=1"), "full", "Unrecognized"],
    [set("a", { ...good, state: secret }), "state: ", '"in_progress"'],
    [set("a", { ...good, revision: "1" }), "revision: ", "expected number"],
    [set("a", { ...good, revision: 0 }), "revision: ", ">0"],
    [set("a", { state: "done" }), "revision: ", "expected number"],
    [set("a", { ...good, note: "x".repeat(501) }), "note: ", "500"],
    [set("a", { ...good, id: "b" }), "id", "Unrecognized"],
    [set("a", { ...good, text: secret }), "text", "Unrecognized"],
    [set("a", "[]"), "", "expected object"],
  ];
  for (const [answer, field, rule] of wrong) {
    const { status, data } = await answer;
    expect(status, data.error.message).toBe(422);
    expect(data.error.message).toContain(field);
    expect(data.error.message).toContain(rule);
    expect(data.error.message).not.toContain(secret);
  }
  for (const body of ["{", undefined]) expect(await set("a", body)).toMatchObject({ status: 400, data: { error: { code: "invalid_json" } } });
  expect((await synced())[0]).toMatchObject({ state: "new", revision: 1 });

  await run_sql("DROP TABLE hidden_projects");
  expect(await list({ search: secret })).toEqual({ status: 500, data: { error: { code: "server_error", message: "Something went wrong on the server." } } });
  const logs = JSON.stringify(server.getLogs());
  expect(logs).toContain("GET /agent/ideas failed: D1_ERROR");
  expect(logs).not.toContain(secret);
  expect(logs).not.toContain(token);
});

/** Bun reads YAML, and the tests run on Node. The shell finds Bun on Windows too, where npm installs it as bun.cmd. */
function read_openapi(): any {
  const input = 'console.log(JSON.stringify(Bun.YAML.parse(await Bun.file("openapi.yaml").text())))';
  return JSON.parse(execSync("bun -", { cwd: fileURLToPath(new URL("..", import.meta.url)), input, encoding: "utf8" }));
}

test("openapi.yaml has the routes, input rules, limits and answers of the code", async () => {
  const { paths, components, security } = read_openapi();
  const { schemas } = components;
  expect(security).toEqual([{ agentToken: [] }]);
  expect(components.securitySchemes.agentToken).toMatchObject({ type: "http", scheme: "bearer" });

  const described = Object.entries<Record<string, any>>(paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, { operationId }]) => [path, { method: method.toUpperCase(), action: operationId }]),
  );
  expect(Object.fromEntries(described)).toEqual(ROUTES);

  const { result } = (await (await mcp(token, "tools/list")).json()) as { result: { tools: { name: string; description: string; inputSchema: any }[] } };
  for (const { name, description, inputSchema } of result.tools) {
    const [path, { method }] = Object.entries(ROUTES).find(([, { action }]) => action === name)!;
    const operation = paths[path][method.toLowerCase()];
    expect(operation.description).toBe(description);

    const properties: Record<string, object> = {};
    const required: string[] = [];
    for (const parameter of operation.parameters ?? []) {
      properties[parameter.name] = { ...parameter.schema, description: parameter.description };
      if (parameter.required) required.push(parameter.name);
    }
    if (operation.requestBody) {
      expect(operation.requestBody.description).toContain(String(MAX_BODY_BYTES));
      expect(operation.responses[413].description).toContain(String(MAX_BODY_BYTES));
      expect(schemas.StateChange.additionalProperties).toBe(false);
      Object.assign(properties, schemas.StateChange.properties);
      required.push(...schemas.StateChange.required);
    }
    expect(properties, name).toEqual(inputSchema.properties ?? {});
    expect(required, name).toEqual(inputSchema.required ?? []);
  }

  expect(schemas.State.enum).toEqual(STATES);
  expect(schemas.Counts.required).toEqual(STATES);
  expect(schemas.IdeaList.properties.ideas.maxItems).toBe(PAGE_SIZE);
  expect(schemas.ListedIdea.properties.text.maxLength).toBe(SHORT_TEXT);
  expect(schemas.Idea.properties.text.maxLength).toBe(MAX_TEXT);
  for (const { properties } of [schemas.Idea, schemas.ChangedState]) expect(properties.note).toMatchObject({ maxLength: schemas.StateChange.properties.note.maxLength });
  for (const { properties } of [schemas.Idea, schemas.ListedIdea, schemas.ProjectList.properties.projects.items]) expect(properties.project.maxLength).toBe(MAX_PROJECT);

  const long = "x".repeat(SHORT_TEXT + 1);
  await save(...Array.from({ length: PAGE_SIZE + 1 }, (_, index) => ({ id: `idea-${index}`, text: long, project: "webos" })));
  const has_fields = (answer: object, { properties }: { properties: object }) => expect(Object.keys(answer).sort()).toEqual(Object.keys(properties).sort());
  const projects = (await read("/agent/projects")).data;
  has_fields(projects, schemas.ProjectList);
  has_fields(projects.projects[0], schemas.ProjectList.properties.projects.items);
  has_fields(projects.without_project, schemas.Counts);
  const page = (await list()).data;
  has_fields(page, schemas.IdeaList);
  has_fields(page.ideas[0], schemas.ListedIdea);
  has_fields((await read("/agent/ideas/idea-1")).data, schemas.Idea);

  const { example } = paths["/agent/ideas/{id}/state"].post.requestBody.content["application/json"];
  has_fields((await set("idea-1", { ...example, revision: 1 })).data, schemas.ChangedState);
  const conflict = await set("idea-1", { ...example, revision: 1 });
  has_fields(conflict.data, schemas.Error);
  has_fields(conflict.data.error, schemas.Error.properties.error);
  const { message } = paths["/agent/ideas/{id}/state"].post.responses[409].content["application/json"].example.error;
  expect(conflict.data.error.message).toBe(message.replace("dropped at revision 3", "done at revision 2"));
  const invalid = await list({ state: "open" });
  expect(invalid.data).toEqual(components.responses.InvalidInput.content["application/json"].example);
});
