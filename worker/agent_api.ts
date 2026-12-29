import type * as z from "zod";
import { get_idea, list_ideas, list_projects, set_idea_state } from "./agent_ideas";
import { LIST_IDEAS_INPUT, MAX_BODY_BYTES, NO_INPUT, ROUTES, SET_IDEA_STATE_INPUT } from "./agent_input";
import { require_agent } from "./agents";
import { ApiError, read_json, require_own_origin, respond } from "./respond";

const CHANGE_INPUT = SET_IDEA_STATE_INPUT.omit({ id: true });

const invalid = (message: string): ApiError => new ApiError(422, "invalid_input", message);

function parse<Input extends z.ZodType>(rules: Input, value: unknown): z.output<Input> {
  const { success, data, error } = rules.safeParse(value);
  if (success) return data;
  throw invalid(error.issues.map(({ path, message }) => (path.length ? `${path.join(".")}: ${message}` : message)).join("; "));
}

function parse_query<Input extends z.ZodType>(rules: Input, { searchParams }: URL): z.output<Input> {
  const query = Object.fromEntries(searchParams);
  const repeated = Object.keys(query).find((name) => searchParams.getAll(name).length > 1);
  if (repeated !== undefined) throw invalid(`${repeated}: must be given only once`);
  return parse(rules, query);
}

async function read_body(request: Request): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw new ApiError(413, "too_large", `The request body must have at most ${MAX_BODY_BYTES} bytes.`);
    chunks.push(chunk);
  }
  return read_json(new Response(new Blob(chunks)));
}

/** Answers the plain API, which does the same as the MCP tools. */
export async function serve_agent_api(request: Request, url: URL, env: Env): Promise<Response> {
  const agent = await require_agent(request, url, env);
  if (request.headers.has("origin")) require_own_origin(request, url);

  // An id has only letters, digits, - and _, so there is nothing to decode.
  const [, id = "", rest = ""] = url.pathname.match(/^\/agent\/ideas\/([^/]+)(\/state)?$/) ?? [];
  const path = id ? `/agent/ideas/{id}${rest}` : url.pathname;
  const route = ROUTES[path as keyof typeof ROUTES];
  if (!route) throw new ApiError(404, "not_found", "There is nothing at this address.");
  const { method, action } = route;
  if (request.method !== method) throw new ApiError(405, "method_not_allowed", `Only ${method} is accepted here.`, { allow: method });

  if (action === "list_ideas") return respond(await list_ideas(parse_query(LIST_IDEAS_INPUT, url), env));
  parse_query(NO_INPUT, url);
  switch (action) {
    case "list_projects":
      return respond(await list_projects(env));
    case "get_idea":
      return respond(await get_idea(id, env));
    case "set_idea_state":
      return respond(await set_idea_state({ ...parse(CHANGE_INPUT, await read_body(request)), id }, agent, env));
  }
}
