import { ApiError, is_object, read_json, respond } from "./respond";

const COOKIE = "__Host-session";
/** The longest time browsers keep a cookie. */
const MAX_AGE_S = 400 * 24 * 60 * 60;

const digest = (value: string): Promise<ArrayBuffer> => crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));

const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

export const hash = async (token: string): Promise<string> => hex(new Uint8Array(await digest(token)));

const cookie = (value: string, max_age: number): Record<string, string> => ({
  "set-cookie": `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${max_age}`,
});

export async function is_owner_token(token: unknown, env: Env): Promise<boolean> {
  if (typeof token !== "string" || !env.OWNER_TOKEN) return false;
  const [given, expected] = await Promise.all([digest(token), digest(env.OWNER_TOKEN)]);
  return crypto.subtle.timingSafeEqual(given, expected);
}

/** Every place that takes the owner's token counts against the same limit. */
export async function limit_token_tries(request: Request, env: Env): Promise<void> {
  const { success } = await env.LOGIN_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "" });
  if (!success) throw new ApiError(429, "too_many_attempts", "Too many login attempts. Try again in a minute.");
}

export async function login(request: Request, env: Env): Promise<Response> {
  await limit_token_tries(request, env);

  const body = await read_json(request);
  if (!is_object(body) || !(await is_owner_token(body.token, env))) {
    throw new ApiError(401, "wrong_token", "The token is wrong.");
  }

  const session = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare("INSERT INTO sessions (token_hash, created) VALUES (?, ?)").bind(await hash(session), Date.now()).run();
  return respond({ ok: true }, cookie(session, MAX_AGE_S));
}

/** Returns the hash of the session, or throws when the request has no valid one. */
export async function require_session(request: Request, env: Env): Promise<string> {
  const token = request.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})(?:;|$)`))?.[1];
  if (token) {
    const token_hash = await hash(token);
    const found = await env.DB.prepare("SELECT 1 FROM sessions WHERE token_hash = ? AND created > ?")
      .bind(token_hash, Date.now() - MAX_AGE_S * 1000)
      .first();
    if (found) return token_hash;
  }
  throw new ApiError(401, "unauthorized", "Log in first.");
}

export async function logout(session: string, env: Env): Promise<Response> {
  await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(session).run();
  return respond({ ok: true }, cookie("", 0));
}

/** Ends the logins of all devices, for a lost phone. Agents have their own tokens and stay connected. */
export async function logout_everywhere(env: Env): Promise<Response> {
  await env.DB.prepare("DELETE FROM sessions").run();
  return respond({ ok: true }, cookie("", 0));
}
