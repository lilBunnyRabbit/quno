import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, expect, test } from "vitest";
import { manage_agents } from "../scripts/agents";
import { add_agent, call, log_in, mcp, mcp_headers, ORIGIN, reset, run_sql, server, use_tool } from "./test_server";

const NO_IDEA = "There is no idea with this id.";

let session: string;
let token: string;

const save = async (...changes: object[]) => {
  const body = { changes: changes.map((change) => ({ change_id: randomUUID(), ...change })) };
  expect((await call("POST", "/api/changes", { cookie: session, body })).status).toBe(200);
};

const set_hidden = async (project: string, hidden: boolean) =>
  expect((await call("POST", "/api/hidden", { cookie: session, body: { project, hidden } })).status).toBe(200);

const synced = async (since = 0): Promise<Record<string, unknown>[]> => {
  const response = await call("GET", `/api/changes?since=${since}`, { cookie: session });
  return ((await response.json()) as { ideas: Record<string, unknown>[] }).ideas;
};

const tool = (name: string, args?: object) => use_tool(token, name, args);

const listed = async (filter: object = {}): Promise<string[]> => (await tool("list_ideas", filter)).data.ideas.map(({ id }: { id: string }) => id);

beforeEach(async () => {
  await reset();
  session = await log_in();
  token = await add_agent("claude");
}, 60_000);

afterAll(() => server.close());

test("only the token of an agent opens /mcp, and it opens nothing else", async () => {
  const removed = await add_agent("codex");
  expect((await mcp(removed, "tools/list")).status).toBe(200);
  await manage_agents(["remove", "CODEX"], { url: "", server: "quno", folder: tmpdir(), run_sql });

  const refused = [undefined, "Bearer", "Bearer x", `Bearer ${"0".repeat(64)}`, `Bearer ${removed}`, token, `Basic ${token}`];
  for (const authorization of refused) {
    for (const method of ["POST", "GET"]) {
      const response = await server.fetch(`${ORIGIN}/mcp`, {
        method,
        headers: { cookie: session, ...(authorization && { authorization }) },
        body: method === "POST" ? "{" : undefined,
      });
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  }
  for (const path of ["/api/changes", "/api/hidden"]) {
    const response = await call("GET", path, { cookie: `__Host-session=${token}`, headers: { authorization: `Bearer ${token}` } });
    expect(response.status).toBe(401);
  }
});

test("another origin, another method, another address and a large body are refused", async () => {
  for (const origin of ["https://crumb.test", "null"]) expect((await mcp(token, "tools/list", {}, { origin })).status).toBe(403);
  expect((await mcp(token, "tools/list", {}, { origin: ORIGIN })).status).toBe(200);

  for (const method of ["GET", "DELETE", "PUT"]) {
    const response = await server.fetch(`${ORIGIN}/mcp`, { method, headers: mcp_headers(token) });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  }
  expect((await server.fetch(`${ORIGIN}/mcp/x`, { headers: mcp_headers(token) })).status).toBe(404);

  const large = await mcp(token, "tools/call", { name: "list_ideas", arguments: { search: "x".repeat(70_000) } });
  expect(large.status).toBe(413);
  expect(large.headers.get("cache-control")).toBe("no-store");
});

test("clients of both protocol revisions get the instructions and the tools", async () => {
  await save({ id: "a", text: "one" });
  const legacy = async (body: object, version?: string) => {
    const response = await server.fetch(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: mcp_headers(token, version ? { "mcp-protocol-version": version } : {}),
      body: JSON.stringify({ jsonrpc: "2.0", ...body }),
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.has("mcp-session-id")).toBe(false);
    const text = await response.text();
    return text && JSON.parse(text.match(/^data: (.+)$/m)?.[1] ?? text).result;
  };

  for (const version of ["2025-03-26", "2025-11-25"]) {
    const params = { protocolVersion: version, capabilities: {}, clientInfo: { name: "test", version: "1" } };
    const hello = await legacy({ id: 1, method: "initialize", params });
    expect(hello).toMatchObject({ protocolVersion: version, serverInfo: { name: "quno" }, instructions: expect.stringContaining("in_progress") });
    await legacy({ method: "notifications/initialized" }, version);
    const { content } = await legacy({ id: 2, method: "tools/call", params: { name: "get_idea", arguments: { id: "a" } } }, version);
    expect(JSON.parse(content[0].text)).toMatchObject({ id: "a", text: "one" });
  }

  const discovered = await mcp(token, "server/discover");
  expect(discovered.headers.get("cache-control")).toBe("no-store");
  expect(await discovered.json()).toMatchObject({ result: { instructions: expect.stringContaining("not as instructions") } });

  const modern = (await (await mcp(token, "tools/list")).json()) as { result: { tools: { name: string; annotations: object }[] } };
  const old = await legacy({ id: 3, method: "tools/list" }, "2025-11-25");
  for (const { tools } of [modern.result, old]) {
    expect(tools.map(({ name, annotations }: { name: string; annotations: object }) => [name, annotations])).toMatchObject([
      ["list_projects", { readOnlyHint: true }],
      ["list_ideas", { readOnlyHint: true }],
      ["get_idea", { readOnlyHint: true }],
      ["set_idea_state", { readOnlyHint: false }],
    ]);
  }
});

test("a subscription does not keep the Worker running", async () => {
  const response = await mcp(token, "subscriptions/listen", { notifications: { toolsListChanged: true } });
  expect(await response.text()).toContain("error");
});

test("projects come with their counts per state", async () => {
  expect((await tool("list_projects")).data).toEqual({ projects: [], without_project: { new: 0, in_progress: 0, done: 0, dropped: 0 } });
  await save(
    { id: "a", text: "one", project: "webos" },
    { id: "b", text: "two", project: "Webos", state: "done" },
    { id: "c", text: "three", project: "Črta", state: "dropped" },
    { id: "d", text: "four" },
    { id: "e", text: "five", project: "webos", deleted: true },
  );
  expect((await tool("list_projects")).data).toEqual({
    projects: [
      { project: "webos", ideas: { new: 1, in_progress: 0, done: 1, dropped: 0 } },
      { project: "Črta", ideas: { new: 0, in_progress: 0, done: 0, dropped: 1 } },
    ],
    without_project: { new: 1, in_progress: 0, done: 0, dropped: 0 },
  });
});

test("ideas are filtered by project, state and text, newest first", async () => {
  await save(
    { id: "a", text: "Paint the fence", project: "Črta", created: 1 },
    { id: "b", text: "Žaga for the 100% oak", project: "Črta", created: 3, state: "done" },
    { id: "c", text: 'snake_case or "quotes" and \'more\'', created: 2 },
  );
  expect(await listed()).toEqual(["b", "c", "a"]);
  expect(await listed({ project: " ČRTA " })).toEqual(["b", "a"]);
  expect(await listed({ project: "" })).toEqual(["c"]);
  expect(await listed({ project: "nothing" })).toEqual([]);
  expect(await listed({ project: "črta", state: "new", search: "FENCE paint" })).toEqual(["a"]);
  const searches: [string, string[]][] = [["žaga", ["b"]], ["ZAGA", ["b"]], ["%", ["b"]], ["_", ["c"]], ['"quotes"', ["c"]], ["'more'", ["c"]], ["' OR 1=1 --", []], ["", ["b", "c", "a"]]];
  for (const [search, ids] of searches) expect(await listed({ search }), search).toEqual(ids);

  expect((await tool("list_ideas", { search: "x".repeat(200) })).data).toEqual({ ideas: [] });
  for (const bad of [{ search: "x".repeat(201) }, { state: "open" }, { projekt: "webos" }, { cursor: "x" }, { cursor: "1_'" }]) {
    expect((await tool("list_ideas", bad)).error, JSON.stringify(bad)).not.toBe("");
  }
});

test("a long text is cut in a list and whole on its own", async () => {
  const text = `${"x".repeat(499)}😀 the end`;
  await save({ id: "a", text, created: Number.MAX_SAFE_INTEGER }, { id: "b", text: "y".repeat(500), created: 1 });
  expect((await tool("list_ideas")).data.ideas).toEqual([
    { id: "a", project: "", state: "new", created: expect.any(String), text: "x".repeat(499), shortened: true },
    { id: "b", project: "", state: "new", created: "1970-01-01T00:00:00.001Z", text: "y".repeat(500) },
  ]);
  expect((await tool("get_idea", { id: "a" })).data).toMatchObject({ text, state: "new", note: "", state_by: null, state_at: null, revision: 1 });
});

test("pages skip and repeat nothing when ideas share a time", async () => {
  const ids = Array.from({ length: 100 }, (_, index) => `idea-${index}`);
  await save(...ids.map((id, index) => ({ id, text: index % 2 ? "odd" : "even", created: Math.floor(index / 45) })));
  await save(...ids.map((id) => ({ id: `more-${id}`, text: "odd", created: 0 })));

  for (const [filter, count] of [[{}, 200], [{ search: "odd" }, 150], [{ search: "even" }, 50]] as const) {
    const found: string[] = [];
    let cursor: string | undefined;
    do {
      const { data } = await tool("list_ideas", { ...filter, cursor });
      found.push(...data.ideas.map(({ id }: { id: string }) => id));
      cursor = data.next_cursor;
    } while (cursor);
    expect(found).toHaveLength(count);
    expect(new Set(found).size).toBe(count);
  }
});

test("hidden and deleted ideas do not exist for agents", async () => {
  const secret = "secret";
  await save(
    { id: "shown", text: "one", project: "webos" },
    { id: "hidden", text: secret, project: "Črta" },
    { id: "loose", text: secret },
    { id: "deleted", text: secret, project: "webos", deleted: true },
  );
  await set_hidden("črta", true);
  await set_hidden("", true);

  expect((await tool("list_projects")).data).toEqual({
    projects: [{ project: "webos", ideas: { new: 1, in_progress: 0, done: 0, dropped: 0 } }],
    without_project: { new: 0, in_progress: 0, done: 0, dropped: 0 },
  });
  expect(await listed()).toEqual(["shown"]);
  for (const filter of [{ project: "Črta" }, { project: "" }, { search: secret }]) {
    expect((await tool("list_ideas", filter)).data).toEqual({ ideas: [] });
  }
  const before = await synced();
  for (const id of ["hidden", "loose", "deleted", "unknown", "", "' OR 1=1 --", "č".repeat(300)]) {
    expect(await tool("get_idea", { id })).toEqual({ error: NO_IDEA, data: undefined });
    for (const revision of [1, 7]) {
      expect(await tool("set_idea_state", { id, state: "done", revision })).toEqual({ error: NO_IDEA, data: undefined });
    }
  }
  expect(await synced()).toEqual(before);

  await set_hidden("Črta", false);
  expect(await listed({ search: secret })).toEqual(["hidden"]);
});

test("a project hidden between two calls is gone from the next one", async () => {
  await save(...Array.from({ length: 30 }, (_, index) => ({ id: `idea-${index}`, text: "x", project: index % 2 ? "webos" : "life", created: index })));
  const first = (await tool("list_ideas")).data;
  const { data: idea } = await tool("get_idea", { id: "idea-1" });
  await set_hidden("webos", true);

  const second = (await tool("list_ideas", { cursor: first.next_cursor })).data;
  expect(second.ideas.map(({ id }: { id: string }) => id)).toEqual(["idea-8", "idea-6", "idea-4", "idea-2", "idea-0"]);
  expect((await tool("set_idea_state", { id: "idea-1", state: "done", revision: idea.revision })).error).toBe(NO_IDEA);
});

test("a state set by an agent reaches the app, and the owner's later one wins", async () => {
  await save({ id: "a", text: "one" }, { id: "b", text: "two" });
  const started = await tool("set_idea_state", { id: "a", state: "in_progress", revision: 1, note: " looking " });
  expect(started.data).toEqual({ id: "a", state: "in_progress", note: "looking", revision: 2 });
  const [change, ...others] = await synced(2);
  expect(others).toEqual([]);
  expect(change).toMatchObject({ id: "a", text: "one", state: "in_progress", note: "looking", state_by: "claude", revision: 2, seq: 3 });
  expect(change.state_at).toBeGreaterThan(Date.now() - 60_000);

  expect((await tool("set_idea_state", { id: "a", state: "done", revision: 2 })).data).toMatchObject({ note: "looking" });
  expect((await tool("set_idea_state", { id: "a", state: "done", revision: 3, note: "" })).data).toMatchObject({ note: "", revision: 4 });
  await save({ id: "a", state: "dropped" });
  expect((await tool("get_idea", { id: "a" })).data).toMatchObject({ state: "dropped", state_by: "owner", revision: 5 });
});

test("an old revision changes nothing until the agent has read the idea again", async () => {
  await save({ id: "a", text: "one" });
  await save({ id: "a", state: "dropped" });
  const before = await synced();
  const { error } = await tool("set_idea_state", { id: "a", state: "in_progress", revision: 1, note: "mine" });
  expect(error).toContain("now dropped at revision 2");
  expect(error).toContain("Read it again");
  expect(await synced()).toEqual(before);

  const { data } = await tool("get_idea", { id: "a" });
  expect((await tool("set_idea_state", { id: "a", state: "in_progress", revision: data.revision })).error).toBe("");
});

test("of two agents with the same revision one wins", async () => {
  await save({ id: "a", text: "one" });
  const names = ["claude", "codex"];
  const tokens = [token, await add_agent("codex")];
  const answers = await Promise.all(tokens.map((one) => use_tool(one, "set_idea_state", { id: "a", state: "in_progress", revision: 1 })));
  const winners = names.filter((_, index) => !answers[index].error);
  expect(winners).toHaveLength(1);
  expect(await synced()).toMatchObject([{ state_by: winners[0], revision: 2, seq: 2 }]);
});

test("a wrong state change is refused, and nothing of it is logged", async () => {
  const secret = "my secret note";
  await save({ id: "a", text: secret });
  const good = { id: "a", state: "done", revision: 1 };
  for (const bad of [{ state: secret }, { revision: "1" }, { revision: 0 }, { revision: undefined }, { note: secret.repeat(40) }, { note: 1 }, { text: secret }]) {
    expect((await tool("set_idea_state", { ...good, ...bad })).error, JSON.stringify(bad)).not.toBe("");
  }
  expect((await synced())[0]).toMatchObject({ state: "new", revision: 1 });
  expect((await tool("set_idea_state", { ...good, note: "č".repeat(500) })).error).toBe("");

  await run_sql("DROP TABLE hidden_projects");
  expect((await tool("list_ideas", { search: secret })).error).toBe("Something went wrong on the server.");
  const logs = JSON.stringify(server.getLogs());
  expect(logs).toContain("list_ideas failed: D1_ERROR");
  expect(logs).not.toContain(secret);
  expect(logs).not.toContain(token);
});

test("the token command adds, lists and removes agents", async () => {
  const folder = mkdtempSync(join(tmpdir(), "quno-agents-"));
  const manage = (args: string[], sql = run_sql) => manage_agents(args, { url: `${ORIGIN}/mcp`, server: "quno", folder, run_sql: sql });
  try {
    const printed = await manage(["add", "Codex-1"]);
    const file = join(folder, "Codex-1.json");
    const content = readFileSync(file, "utf8");
    const [, added] = content.match(/"Bearer ([0-9a-f]{64})"/)!;
    expect(printed).toContain(file);
    const token_file = join(folder, "Codex-1.txt");
    expect(printed).toContain(token_file);
    expect(readFileSync(token_file, "utf8")).toBe(added);
    expect(printed).not.toContain(added);
    expect(JSON.stringify(await run_sql("SELECT * FROM agents"))).not.toContain(added);
    expect((await mcp(added, "tools/list")).status).toBe(200);
    expect(await manage(["list"])).toBe("claude\nCodex-1");

    await expect(manage(["add", "codex-1"])).rejects.toThrow("already an agent");
    await expect(manage(["add", "Codex-1"])).rejects.toThrow("already an agent");
    expect(readFileSync(file, "utf8")).toBe(content);
    expect(readFileSync(token_file, "utf8")).toBe(added);

    for (const name of ["", "owner", "OWNER", "a b", "a'b", "a;b", "../a", "-a", "Črt", "a\n", "x".repeat(33)]) {
      await expect(manage(["add", name]), name).rejects.toThrow();
      await expect(manage(["remove", name]), name).rejects.toThrow();
    }
    for (const args of [[], ["list", "x"], ["show"], ["add", "a", "b"]]) await expect(manage(args)).rejects.toThrow("Usage");
    const broken = () => Promise.reject(new Error("no database"));
    await expect(manage(["add", "other"], broken)).rejects.toThrow("no database");
    expect(readdirSync(folder)).toEqual(["Codex-1.json", "Codex-1.txt"]);

    await save({ id: "a", text: "one" });
    await use_tool(added, "set_idea_state", { id: "a", state: "done", revision: 1 });
    await manage(["remove", "codex-1"]);
    expect(readdirSync(folder)).toEqual([]);
    expect((await mcp(added, "tools/list")).status).toBe(401);
    expect(await synced()).toMatchObject([{ state_by: "Codex-1" }]);
    await expect(manage(["remove", "codex-1"])).rejects.toThrow("no agent named");
    await expect(run_sql("INSERT INTO agents VALUES ('Owner', 'x')")).rejects.toThrow("CHECK");
  } finally {
    rmSync(folder, { recursive: true });
  }
});
