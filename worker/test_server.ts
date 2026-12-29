import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createTestHarness } from "wrangler";
import { manage_agents, type Target } from "../scripts/agents";

/** The test server passes everything on as http, which the login for ChatGPT accepts only from this machine. */
export const ORIGIN = "http://localhost";
export const TOKEN = "test-token";
const ROOT = fileURLToPath(new URL("..", import.meta.url));

export const workers = (OWNER_TOKEN: string) => [
  { configPath: "wrangler.jsonc", secrets: { OWNER_TOKEN } },
];

// Wrangler does not start without the folder of the built app, and tests run before the build.
mkdirSync(`${ROOT}dist`, { recursive: true });

export const server = createTestHarness({ root: ROOT, workers: workers(TOKEN) });

let agent_token = "";

/** Starts the Worker when needed, with an empty database. */
export async function reset(): Promise<void> {
  await server.listen();
  await server.reset();
  await server.getWorker().applyD1Migrations("DB");
  agent_token = "";
}

interface CallOptions {
  body?: unknown;
  cookie?: string;
  headers?: Record<string, string>;
}

export const call = (method: string, path: string, { body, cookie, headers }: CallOptions = {}) =>
  server.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { origin: ORIGIN, ...(cookie && { cookie }), ...headers },
    body: typeof body === "string" || body === undefined ? body : JSON.stringify(body),
  });

/** Returns the cookie of a new session. */
export async function log_in(): Promise<string> {
  const response = await call("POST", "/api/login", { body: { token: TOKEN } });
  if (response.status !== 200) throw new Error(`login answered ${response.status}`);
  return response.headers.get("set-cookie")!.split(";")[0];
}

export const run_sql: Target["run_sql"] = async (sql) => {
  const { DB } = await server.getWorker().getEnv();
  return (await DB.prepare(sql).all()).results;
};

/** Adds an agent with the real command and returns its token. */
export async function add_agent(name: string): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), "quno-agents-"));
  try {
    await manage_agents(["add", name], { url: `${ORIGIN}/mcp`, server: "quno", folder, run_sql });
    const { headers } = JSON.parse(readFileSync(join(folder, `${name}.json`), "utf8"));
    return headers.Authorization.slice("Bearer ".length);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

const PROTOCOL = "2026-07-28";
const META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL,
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

/** The headers of an MCP client, without the Origin that only browsers send. */
export const mcp_headers = (token: string, headers: Record<string, string> = {}): Record<string, string> => ({
  authorization: `Bearer ${token}`,
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
  ...headers,
});

/** Sends one request the way clients of the 2026-07-28 revision do. */
export const mcp = (token: string, method: string, params: object = {}, headers: Record<string, string> = {}) =>
  server.fetch(`${ORIGIN}/mcp`, {
    method: "POST",
    headers: mcp_headers(token, {
      "mcp-protocol-version": PROTOCOL,
      "mcp-method": method,
      ...("name" in params && { "mcp-name": String(params.name) }),
      ...headers,
    }),
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: META } }),
  });

export interface ToolAnswer {
  /** The error message when the tool refused, else empty. */
  error: string;
  data: any;
}

export async function use_tool(token: string, name: string, args: object = {}): Promise<ToolAnswer> {
  const response = await mcp(token, "tools/call", { name, arguments: args });
  if (response.status !== 200) throw new Error(`${name} answered ${response.status}`);
  const { result } = (await response.json()) as { result: { isError?: boolean; content: { text: string }[] } };
  const [{ text }] = result.content;
  return result.isError ? { error: text, data: undefined } : { error: "", data: JSON.parse(text) };
}

/** An agent named "agent" reads the idea and sets its state. */
export async function agent_sets(id: string, state: string, note: string): Promise<void> {
  agent_token ||= await add_agent("agent");
  const read = await use_tool(agent_token, "get_idea", { id });
  const set = await use_tool(agent_token, "set_idea_state", { id, state, note, revision: read.data?.revision });
  if (set.error) throw new Error(set.error);
}
