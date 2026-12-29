import { createHash, createSign, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { manage_agents } from "../scripts/agents";
import { add_agent, call, log_in, mcp, ORIGIN, reset, run_sql, server, TOKEN, use_tool } from "./test_server";

const CHATGPT = "https://chatgpt.com";
const CLIENT = `${CHATGPT}/oauth/client.json`;
const REDIRECT = `${CHATGPT}/connector_platform_oauth_redirect`;
const RESOURCE = `${ORIGIN}/mcp`;
const ELSEWHERE = "https://crumb.test/callback";
const DAY_S = 24 * 60 * 60;

/** Both ways that ChatGPT can name itself. */
const VARIANTS = [
  { client_id: CLIENT, redirect_uri: REDIRECT },
  { client_id: `${CHATGPT}/oauth/abc-123/client.json`, redirect_uri: `${CHATGPT}/connector/oauth/abc-123` },
];

const KEYS = `${CHATGPT}/oauth/jwks.json`;
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

const verifier = randomBytes(32).toString("base64url");

const ASKED = {
  ...VARIANTS[0],
  response_type: "code",
  scope: "ideas",
  state: "the state",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  code_challenge_method: "S256",
  resource: RESOURCE,
};

type Changes = Record<string, string | undefined>;

interface Tokens {
  access_token: string;
  refresh_token: string;
}

/** The addresses that the Worker fetched. */
let fetched: string[];
let client_name: string;

/** Leaves out what is undefined. */
const form = (values: Changes): URLSearchParams =>
  new URLSearchParams(Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== undefined));

const page_path = (changes: Changes = {}) => `/authorize?${form({ ...ASKED, ...changes })}`;

const open_page = (changes?: Changes) => server.fetch(`${ORIGIN}${page_path(changes)}`, { redirect: "manual" });

const answer_page = (values: Changes, changes?: Changes, headers: Record<string, string> = {}) =>
  server.fetch(`${ORIGIN}${page_path(changes)}`, {
    method: "POST",
    redirect: "manual",
    headers: { origin: ORIGIN, "content-type": "application/x-www-form-urlencoded", ...headers },
    body: form(values).toString(),
  });

const allow = (changes?: Changes) => answer_page({ decision: "allow", password: TOKEN }, changes);

const sent_to = (response: Response): URL => {
  expect(response.status).toBe(303);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return new URL(response.headers.get("location")!);
};

const get_code = async (changes?: Changes): Promise<string> => sent_to((await allow(changes)) as unknown as Response).searchParams.get("code")!;

const post_token = (values: Changes) =>
  server.fetch(`${ORIGIN}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form(values).toString(),
  });

const exchange = (code: string, changes: Changes = {}) =>
  post_token({ grant_type: "authorization_code", ...VARIANTS[0], code, code_verifier: verifier, resource: RESOURCE, ...changes });

const refresh = (refresh_token: string, changes: Changes = {}) =>
  post_token({ grant_type: "refresh_token", client_id: CLIENT, refresh_token, resource: RESOURCE, ...changes });

/** What ChatGPT signs to prove that a request to the token endpoint is its own. */
const signed = (client_id: string): Changes => {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: client_id, sub: client_id, aud: `${ORIGIN}/oauth/token`, iat: now, exp: now + 60, jti: randomUUID() };
  const content = [{ alg: "RS256", kid: "1", typ: "JWT" }, claims].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
  const signature = createSign("RSA-SHA256").update(content).sign(privateKey, "base64url");
  return { client_assertion: `${content}.${signature}`, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer" };
};

const connect = async (): Promise<Tokens> => {
  const response = await exchange(await get_code());
  expect(response.status).toBe(200);
  return (await response.json()) as Tokens;
};

const manage = (...args: string[]) => manage_agents(args, { url: RESOURCE, server: "quno", folder: tmpdir(), run_sql });

const mcp_status = async (token: string) => (await mcp(token, "tools/list")).status;

const kv = async () => (await server.getWorker().getEnv()).OAUTH_KV;

const kv_keys = async (): Promise<string[]> => (await (await kv()).list()).keys.map(({ name }: { name: string }) => name);

beforeEach(async () => {
  await reset();
  fetched = [];
  client_name = "ChatGPT";
  const real_fetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const address = input instanceof Request ? input.url : String(input);
    if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(address)) return real_fetch(input, init);
    fetched.push(address);
    const variant = VARIANTS.find(({ client_id }) => client_id === address);
    if (address === KEYS) return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "1", alg: "RS256", use: "sig" }] });
    if (!variant) return new Response("", { status: 403 });
    // As in the real document on 2026-12-29.
    return Response.json({
      client_id: address,
      client_name,
      // The last one stands for any address that must not get access although the document has it.
      redirect_uris: [variant.redirect_uri, ELSEWHERE],
      grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"],
      response_types: ["code"],
      token_endpoint_auth_method: "private_key_jwt",
      token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
      token_endpoint_auth_signing_alg: "RS256",
      jwks_uri: KEYS,
    });
  });
}, 60_000);

afterEach(() => vi.unstubAllGlobals());
afterAll(() => server.close());

test.each(VARIANTS)("ChatGPT finds the login, connects as $client_id and works on ideas", async (variant) => {
  const session = await log_in();
  const changes = [{ change_id: "1", id: "a", text: "one" }, { change_id: "2", id: "b", text: "two", project: "life" }];
  await call("POST", "/api/changes", { cookie: session, body: { changes } });
  await call("POST", "/api/hidden", { cookie: session, body: { project: "life", hidden: true } });

  const refused = await server.fetch(RESOURCE, { method: "POST" });
  expect(refused.status).toBe(401);
  const metadata_url = refused.headers.get("www-authenticate")!.match(/resource_metadata="([^"]+)"/)![1];
  const resource = (await (await server.fetch(metadata_url)).json()) as Record<string, string[]>;
  expect(resource).toMatchObject({ resource: RESOURCE, authorization_servers: [ORIGIN], scopes_supported: ["ideas"] });
  const metadata = (await (await server.fetch(`${resource.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json()) as Record<string, unknown>;
  expect(metadata).toMatchObject({
    issuer: ORIGIN,
    authorization_endpoint: `${ORIGIN}/authorize`,
    token_endpoint: `${ORIGIN}/oauth/token`,
    code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  });
  expect(metadata.token_endpoint_auth_methods_supported).toEqual(expect.arrayContaining(["none", "private_key_jwt"]));
  expect(metadata).not.toHaveProperty("registration_endpoint");

  const back = sent_to((await allow(variant)) as unknown as Response);
  expect(back.origin + back.pathname).toBe(variant.redirect_uri);
  expect(back.searchParams.get("state")).toBe(ASKED.state);
  expect(back.searchParams.get("iss")).toBe(ORIGIN);

  const response = await exchange(back.searchParams.get("code")!, { ...variant, ...signed(variant.client_id) });
  expect(response.headers.get("cache-control")).toContain("no-store");
  const first = (await response.json()) as Tokens;
  expect(first).toMatchObject({ expires_in: 3600, scope: "ideas" });
  expect(await manage("list")).toBe("chatgpt");

  expect((await use_tool(first.access_token, "list_ideas")).data.ideas).toMatchObject([{ id: "a" }]);
  expect((await use_tool(first.access_token, "set_idea_state", { id: "a", state: "done", revision: 1 })).error).toBe("");
  const proof = signed(variant.client_id);
  const second = (await (await refresh(first.refresh_token, { client_id: variant.client_id, ...proof })).json()) as Tokens;
  expect((await refresh(second.refresh_token, { client_id: variant.client_id, ...proof })).status).toBe(401);
  expect((await use_tool(second.access_token, "get_idea", { id: "a" })).data).toMatchObject({ state: "done", state_by: "chatgpt" });

  const listed = (await (await mcp(second.access_token, "tools/list")).json()) as { result: { tools: { _meta: object }[] } };
  expect(listed.result.tools).toHaveLength(4);
  for (const { _meta } of listed.result.tools) expect(_meta).toMatchObject({ securitySchemes: [{ type: "oauth2", scopes: ["ideas"] }] });
});

test("the page is locked down, says who asks and stores nothing about the request", async () => {
  client_name = '<img src=x onerror="alert(1)"> & Co';
  const response = await open_page({ state: '"><script>' });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("x-frame-options")).toBe("DENY");
  expect(response.headers.has("set-cookie")).toBe(false);
  const policy = response.headers.get("content-security-policy");
  for (const rule of ["default-src 'none'", "frame-ancestors 'none'", "form-action 'self' https://chatgpt.com"]) expect(policy).toContain(rule);

  const html = await response.text();
  expect(html).toContain("chatgpt.com");
  expect(html).toContain("&#60;img src=x onerror=&#34;alert(1)&#34;&#62; &#38; Co");
  expect(html).not.toMatch(/<script|<img/);

  // Only a copy of the one fixed client document, for when ChatGPT's host is down.
  expect((await open_page(VARIANTS[1])).status).toBe(200);
  await exchange("owner:x:x", VARIANTS[1]);
  expect(await kv_keys()).toEqual([expect.stringMatching(/^cimd:/)]);
  expect(await manage("list")).toBe("There are no agents.");
});

test("only ChatGPT gets the page, and others never get a redirect or a request from the Worker", async () => {
  const refused: Changes[] = [
    { client_id: "https://crumb.test/client.json" },
    { client_id: "https://chatgpt.com.crumb.test/client.json" },
    { client_id: "https://chatgpt.com@crumb.test/client.json" },
    { client_id: "http://chatgpt.com/oauth/client.json" },
    { client_id: `${CHATGPT}/download` },
    { client_id: `${CHATGPT}/oauth/a/b/client.json` },
    { client_id: `${CLIENT}?x` },
    { client_id: "some-id" },
    { client_id: undefined },
    { redirect_uri: ELSEWHERE },
    { redirect_uri: "https://crumb.test/other" },
    { redirect_uri: undefined },
    // A mistake that is otherwise answered with a redirect.
    { redirect_uri: ELSEWHERE, code_challenge: undefined },
  ];
  for (const changes of refused) {
    for (const response of [await open_page(changes), await allow(changes)]) {
      expect(response.status, JSON.stringify(changes)).toBe(400);
      expect(response.headers.has("location")).toBe(false);
      expect(await response.text()).toContain("Only ChatGPT can connect here.");
    }
  }
  const assertion = `x.${Buffer.from(JSON.stringify({ iss: "https://crumb.test/client.json" })).toString("base64url")}.x`;
  for (const values of [
    { client_id: "https://crumb.test/client.json" },
    { client_id: `${CHATGPT}/download` },
    { client_id: undefined, client_assertion: assertion, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer" },
  ]) {
    expect((await exchange("owner:x:x", values)).status).toBe(401);
  }
  expect(fetched).toEqual([]);

  for (const changes of [{ redirect_uri: `${CHATGPT}/other` }, { client_id: `${CHATGPT}/oauth/unknown/client.json` }]) {
    const response = await open_page(changes);
    expect(response.status).toBe(400);
    expect(response.headers.has("location")).toBe(false);
  }
  for (const path of ["/oauth/register", "/oauth/token", "/.well-known/openid-configuration"]) expect((await call("GET", path)).status).toBe(404);
  expect((await call("POST", "/oauth/register", { body: { redirect_uris: [REDIRECT] } })).status).toBe(404);
});

test("a request without PKCE or for another resource goes back to ChatGPT with an error", async () => {
  const wrong: [Changes, string][] = [
    [{ code_challenge: undefined, code_challenge_method: undefined }, "invalid_request"],
    [{ code_challenge_method: "plain" }, "invalid_request"],
    [{ resource: `${ORIGIN}/api` }, "invalid_target"],
    [{ resource: "https://crumb.test/mcp" }, "invalid_target"],
  ];
  for (const [changes, error] of wrong) {
    for (const response of [await open_page(changes), await allow(changes)]) {
      const back = sent_to(response as unknown as Response);
      expect(back.origin + back.pathname).toBe(REDIRECT);
      expect(Object.fromEntries(back.searchParams), JSON.stringify(changes)).toMatchObject({ error, state: ASKED.state, iss: ORIGIN });
      expect(back.searchParams.has("code")).toBe(false);
    }
  }
  expect(await manage("list")).toBe("There are no agents.");
});

test("a code works once, and only with everything it was made for", async () => {
  const code = await get_code();
  for (const changes of [
    { code_verifier: randomBytes(32).toString("base64url") },
    { code_verifier: undefined },
    { resource: "https://crumb.test/mcp" },
    { redirect_uri: ELSEWHERE },
    VARIANTS[1],
  ]) {
    expect((await exchange(code, changes)).status, JSON.stringify(changes)).toBe(400);
  }
  const { access_token, refresh_token } = (await (await exchange(code)).json()) as Tokens;
  expect((await refresh(refresh_token, { resource: "https://crumb.test/mcp" })).status).toBe(400);
  expect(await mcp_status(access_token)).toBe(200);

  expect((await exchange(code)).status).toBe(400);
  expect(await mcp_status(access_token)).toBe(401);
  expect((await refresh(refresh_token)).status).toBe(400);
});

test("Allow needs the owner's token, and wrong ones run into the login limit", async () => {
  const session = await log_in();
  const wrong = await answer_page({ decision: "allow", password: "wrong" }, {}, { cookie: session });
  expect(wrong.status).toBe(401);
  expect(await wrong.text()).toContain("The token is wrong.");
  expect((await answer_page({ decision: "allow" }, {}, { cookie: session })).status).toBe(401);

  const statuses: number[] = [];
  for (let attempt = 0; attempt < 12; attempt++) statuses.push((await answer_page({ decision: "allow", password: "wrong" })).status);
  expect(statuses).toContain(429);
  expect(await manage("list")).toBe("There are no agents.");
  expect((await kv_keys()).filter((key) => !key.startsWith("cimd:"))).toEqual([]);

  const logins: number[] = [];
  for (let attempt = 0; attempt < 6; attempt++) logins.push((await call("POST", "/api/login", { body: { token: TOKEN } })).status);
  expect(logins).toContain(429);
});

test("Deny and a form from another site connect nothing", async () => {
  // Also with the right token, and when the form says nothing.
  for (const decision of ["deny", undefined]) {
    const back = sent_to((await answer_page({ decision, password: TOKEN })) as unknown as Response);
    expect(back.origin + back.pathname).toBe(REDIRECT);
    expect(Object.fromEntries(back.searchParams)).toEqual({ error: "access_denied", state: ASKED.state, iss: ORIGIN });
  }
  for (const origin of ["https://crumb.test", CHATGPT, "null", ""]) {
    const response = await answer_page({ decision: "allow", password: TOKEN }, {}, { origin });
    expect(response.status, origin).toBe(403);
    expect(response.headers.get("content-type")).toContain("text/html");
  }
  expect((await answer_page({}, {}, { "content-type": "text/plain" })).status).toBe(400);
  expect(await manage("list")).toBe("There are no agents.");
});

test("removing the agent ends access and refresh, and connecting again works", async () => {
  const { access_token, refresh_token } = await connect();
  expect(await mcp_status(access_token)).toBe(200);
  await expect(manage("add", "chatgpt")).rejects.toThrow("already an agent");
  expect(await manage("remove", "chatgpt")).not.toContain("claude mcp");

  expect(await mcp_status(access_token)).toBe(401);
  const refused = await refresh(refresh_token);
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({ error: "invalid_grant" });
  expect(await mcp_status((await connect()).access_token)).toBe(200);
});

test("a code from before the agent was removed gives nothing", async () => {
  const code = await get_code();
  await manage("remove", "chatgpt");
  expect((await exchange(code)).status).toBe(400);
});

test("allowing again ends the earlier connection", async () => {
  const earlier = await connect();
  const variant = VARIANTS[1];
  const later = (await (await exchange(await get_code(variant), variant)).json()) as Tokens;
  expect(await manage("list")).toBe("chatgpt");
  expect(await mcp_status(earlier.access_token)).toBe(401);
  expect((await refresh(earlier.refresh_token)).status).toBe(400);
  expect(await mcp_status(later.access_token)).toBe(200);
  expect((await refresh(later.refresh_token, { client_id: variant.client_id })).status).toBe(200);
});

test("a fixed agent named chatgpt is never replaced", async () => {
  const fixed = await add_agent("ChatGPT");
  const before = await run_sql("SELECT * FROM agents");
  const response = await allow();
  expect(response.status).toBe(409);
  expect(response.headers.has("location")).toBe(false);
  expect(await response.text()).toContain("bun run agent remove chatgpt");
  expect(await run_sql("SELECT * FROM agents")).toEqual(before);
  expect(await mcp_status(fixed)).toBe(200);
});

test("the connection ends 90 days after its last refresh", async () => {
  const expires_in_days = async () => {
    const { keys } = await (await kv()).list({ prefix: "grant:" });
    expect(keys).toHaveLength(1);
    return (keys[0].expiration - Date.now() / 1000) / DAY_S;
  };
  const { refresh_token } = await connect();
  expect(await expires_in_days()).toBeCloseTo(90, 1);

  const store = await kv();
  const [{ name }] = (await store.list({ prefix: "grant:" })).keys;
  const grant = (await store.get(name, "json")) as { expiresAt: number };
  await store.put(name, JSON.stringify({ ...grant, expiresAt: grant.expiresAt - 80 * DAY_S }), { expirationTtl: 10 * DAY_S });
  expect((await refresh(refresh_token)).status).toBe(200);
  expect(await expires_in_days()).toBeCloseTo(90, 1);
});

test("the token of a connection opens only /mcp", async () => {
  const { access_token, refresh_token } = await connect();
  for (const token of [access_token, refresh_token]) {
    const headers = { authorization: `Bearer ${token}` };
    for (const path of ["/api/changes", "/api/hidden"]) {
      expect((await call("GET", path, { cookie: `__Host-session=${token}`, headers })).status).toBe(401);
    }
    expect((await call("POST", "/api/changes", { headers, body: { changes: [] } })).status).toBe(401);
  }
  expect(await mcp_status(refresh_token)).toBe(401);
  const marker = (await run_sql("SELECT token_hash FROM agents"))[0].token_hash as string;
  expect(await mcp_status(marker)).toBe(401);
});

test("a logout everywhere leaves both kinds of agents connected", async () => {
  const fixed = await add_agent("claude");
  const { access_token, refresh_token } = await connect();
  expect((await call("POST", "/api/logout-everywhere", { cookie: await log_in() })).status).toBe(200);
  expect(await mcp_status(fixed)).toBe(200);
  expect(await mcp_status(access_token)).toBe(200);
  expect((await refresh(refresh_token)).status).toBe(200);
});

test("without the store fixed agents still work and connections do not", async () => {
  const fixed = await add_agent("claude");
  const { access_token } = await connect();
  const store = await kv();
  for (const key of await kv_keys()) await store.delete(key);
  expect(await mcp_status(fixed)).toBe(200);
  expect(await mcp_status(access_token)).toBe(401);
});

test("no token or code reaches the logs or the store", async () => {
  await answer_page({ decision: "allow", password: "my wrong token" });
  const code = await get_code();
  await exchange(code, { code_verifier: "wrong" });
  const { access_token, refresh_token } = (await (await exchange(code)).json()) as Tokens;
  await refresh(refresh_token, { client_id: VARIANTS[1].client_id });
  await exchange(code);
  await connect();
  await run_sql("DROP TABLE agents");
  expect((await allow()).status).toBe(500);
  expect(await mcp_status(access_token)).toBe(401);

  const store = await kv();
  const stored = await Promise.all((await kv_keys()).map(async (key) => key + (await store.get(key))));
  const logs = JSON.stringify(server.getLogs());
  expect(logs).toContain("OAuth answered 400 invalid_grant: code_verifier_mismatch");
  expect(logs).toContain("POST /authorize failed: D1_ERROR");
  for (const text of [logs, stored.join()]) {
    for (const secret of [TOKEN, "my wrong token", code, access_token, refresh_token]) expect(text).not.toContain(secret);
  }
});
