import { marker_of_token, OAUTH_SCOPE, RESOURCE_METADATA_PATH } from "./oauth";
import { ApiError } from "./respond";
import { hash } from "./sessions";

const FIXED_TOKEN = /^[0-9a-f]{64}$/i;

/** Returns the name of the agent whose token the request carries, or throws when there is none. */
export async function require_agent(request: Request, url: URL, env: Env): Promise<string> {
  const token = request.headers.get("authorization")?.match(/^Bearer +(\S+)$/i)?.[1];
  const token_hash = token && (FIXED_TOKEN.test(token) ? await hash(token) : await marker_of_token(token, url.origin, env));
  const name = token_hash && (await env.DB.prepare("SELECT name FROM agents WHERE token_hash = ?").bind(token_hash).first<string>("name"));
  if (name) return name;

  const challenge = `Bearer resource_metadata="${url.origin}${RESOURCE_METADATA_PATH}", scope="${OAUTH_SCOPE}"`;
  throw new ApiError(401, "unauthorized", "A valid agent token is needed.", {
    "www-authenticate": token ? `${challenge}, error="invalid_token"` : challenge,
  });
}
