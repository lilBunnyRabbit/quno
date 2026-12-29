import { OAuthAuthorizationServer, OAuthError } from "@cloudflare/workers-oauth-provider";
import { respond } from "./respond";

/** The only host whose apps may ask for access, and the only one that access is sent to. */
export const CHATGPT = "https://chatgpt.com";
export const OAUTH_SCOPE = "ideas";
const RESOURCE_PATH = "/mcp";
export const RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${RESOURCE_PATH}`;
const HOUR_S = 60 * 60;
const UNUSED_LIMIT_S = 90 * 24 * HOUR_S;

/** What the tokens of a connection carry. */
interface Connection {
  /** Stands in the agent's row in place of a token's hash. No hash has a colon. */
  marker: string;
}

export const is_chatgpt = (address: string | null): boolean => address !== null && URL.canParse(address) && new URL(address).origin === CHATGPT;

const FIXED_CLIENT = `${CHATGPT}/oauth/client.json`;

/** ChatGPT names itself with the fixed document, or with one that has an id of the connection in its path. */
export const is_client = (id: string | null): boolean => is_chatgpt(id) && /^https:\/\/[^/]+\/oauth\/([^/?#]+\/)?client\.json$/.test(id!);

async function require_connection({ marker }: Connection, env: Env): Promise<void> {
  const found = await env.DB.prepare("SELECT 1 FROM agents WHERE token_hash = ?").bind(marker).first();
  if (!found) throw new OAuthError("invalid_grant", { description: "This connection has ended. Connect again." });
}

export const oauth_server = (origin: string) =>
  new OAuthAuthorizationServer<Env>({
    issuer: origin,
    resources: [origin + RESOURCE_PATH],
    scopesSupported: [OAUTH_SCOPE],
    accessTokenTTL: HOUR_S,
    refreshTokenTTL: UNUSED_LIMIT_S,
    refreshTokenIdleTTL: UNUSED_LIMIT_S,
    clientIdMetadataDocumentEnabled: true,
    clientIdMetadataDocumentFallback: {
      // Runs before the document is fetched, at the token endpoint too, so nobody can make the Worker call other hosts.
      eligible(client_id) {
        if (!is_client(client_id)) throw new Error("not ChatGPT");
        // ChatGPT answers for any made-up id under /oauth/, and a copy of each would use up the store's daily writes.
        return client_id === FIXED_CLIENT;
      },
    },
    tokenExchangeCallback: ({ props, env }) => require_connection(props, env),
    onError: ({ code, status, internal }) => console.warn(`OAuth answered ${status} ${code}: ${internal.reason}`),
  });

export const resource_metadata = (origin: string): Response =>
  respond({
    resource: origin + RESOURCE_PATH,
    authorization_servers: [origin],
    scopes_supported: [OAUTH_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "quno",
  });

export async function marker_of_token(token: string, origin: string, env: Env): Promise<string | undefined> {
  const valid = await oauth_server(origin).validateToken(origin + RESOURCE_PATH, token, env);
  return (valid?.props as Connection | undefined)?.marker;
}

const CONNECT = `INSERT INTO agents (name, token_hash) VALUES ('chatgpt', ?)
  ON CONFLICT (name) DO UPDATE SET token_hash = excluded.token_hash WHERE token_hash LIKE 'oauth:%'
  RETURNING name`;

/** Ends the earlier connection, whose tokens carry another marker. Returns false when a fixed agent has the name. */
export async function connect({ marker }: Connection, env: Env): Promise<boolean> {
  return (await env.DB.prepare(CONNECT).bind(marker).first()) !== null;
}

export const new_connection = (): Connection => ({ marker: `oauth:${crypto.randomUUID()}` });
