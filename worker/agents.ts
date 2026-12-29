import { ApiError } from "./respond";
import { hash } from "./sessions";

/** Returns the name of the agent whose token the request carries, or throws when there is none. */
export async function require_agent(request: Request, env: Env): Promise<string> {
  const token = request.headers.get("authorization")?.match(/^Bearer +([0-9a-f]{64})$/i)?.[1];
  const name = token && (await env.DB.prepare("SELECT name FROM agents WHERE token_hash = ?").bind(await hash(token)).first<string>("name"));
  if (!name) throw new ApiError(401, "unauthorized", "A valid agent token is needed.", { "www-authenticate": "Bearer" });
  return name;
}
