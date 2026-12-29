import { AuthorizationError, authorizationErrorRedirect, CimdFetchError, type ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { CHATGPT, connect, is_chatgpt, is_client, new_connection, OAUTH_SCOPE, oauth_server } from "./oauth";
import { ApiError, require_own_origin } from "./respond";
import { is_owner_token, limit_token_tries } from "./sessions";

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  // form-action also covers the redirect to ChatGPT that answers the form.
  "content-security-policy":
    `default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self' ${CHATGPT}; base-uri 'none'; frame-ancestors 'none'`,
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  // With no-referrer the browser would send "Origin: null" with the form.
  "referrer-policy": "same-origin",
};

/** The colors and sizes are those of src/app.css and the app's components. */
const STYLE = `
:root {
  color-scheme: dark;
  --darker: oklch(0.187 0.0171 230.47);
  --background: oklch(0.255 0.0233 230.47);
  --lightest: oklch(0.357 0.0326 230.47);
  --foreground: oklch(0.745 0.0078 50.47);
  --primary: oklch(0.745 0.0699 122.47);
  --cottontail: oklch(0.949 0.0939 122.47);
  --error: oklch(0.745 0.1398 30);
}
* { box-sizing: border-box; margin: 0; }
body {
  background: var(--background);
  color: var(--foreground);
  font: 1rem/1.5 Inter, ui-sans-serif, system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
  overflow-wrap: anywhere;
}
main { display: grid; gap: 1.5rem; max-width: 28rem; margin: 0 auto; padding: 2rem 1.25rem; }
svg { width: 2rem; height: 2rem; }
h1 { font-size: 1.375rem; line-height: 1.3; font-weight: 600; letter-spacing: -0.011em; text-wrap: balance; }
p, li { text-wrap: pretty; }
strong { font-weight: 600; color: var(--cottontail); }
ul { display: grid; gap: 0.5rem; padding-left: 1.25rem; }
form, label { display: grid; gap: 0.75rem; }
label { gap: 0.5rem; font-weight: 500; }
input {
  width: 100%; height: 3rem; padding: 0 0.875rem; border: 0; border-radius: 10px;
  background: var(--darker); color: inherit; font: inherit; caret-color: var(--primary);
  box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--foreground) 36%, transparent);
}
button {
  min-height: 3rem; padding: 0 1rem; border: 0; border-radius: 10px;
  background: var(--lightest); color: inherit; font: inherit; font-size: 0.9375rem; font-weight: 500;
  cursor: pointer; touch-action: manipulation;
}
button[value="allow"] { background: var(--primary); color: var(--background); font-weight: 600; }
:focus-visible { outline: 2px solid var(--cottontail); outline-offset: 2px; }
.hint { font-size: 0.8125rem; line-height: 1.25rem; }
.problem { color: var(--error); }`;

const escape = (text: string): string => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** The content is HTML, so everything from outside must be escaped in it. */
const page = (title: string, content: string, status: number): Response =>
  new Response(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#17252c">
<title>${title} · quno</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${STYLE}</style>
</head>
<body>
<main>
<svg viewBox="94 94 324 324" fill="currentColor" aria-hidden="true"><path d="M302 129.7A108 108 0 1 0 302 314.3V248.6A62 62 0 1 1 302 195.4Z"/><rect fill="var(--cottontail)" x="316" y="100" width="58" height="312" rx="29"/></svg>
<h1>${title}</h1>
${content}
</main>
</body>
</html>`,
    { status, headers: HEADERS },
  );

export const error_page = ({ message, status }: ApiError): Response => page("Not connected", `<p>${escape(message)}</p>`, status);

function approval_page({ clientName, clientDomain = "" }: ConsentDescription, problem = "", status = 200): Response {
  const name = escape(clientName);
  return page(
    `Allow ${name} to use your ideas?`,
    `<p><strong>${name}</strong> at <strong>${escape(clientDomain)}</strong> asks for access to quno.</p>
<ul>
<li>It can read the ideas you do not hide from agents.</li>
<li>It can set their state and note.</li>
<li>It cannot add, edit, move or delete ideas.</li>
</ul>
<p>Allow this only if you started it in ChatGPT just now. It replaces an earlier ChatGPT connection.</p>
<form method="post">
<input type="text" name="username" autocomplete="username" value="quno" hidden readonly>
<label>Token
<input type="password" name="password" autocomplete="current-password" enterkeyhint="go" required aria-describedby="hint"${problem && ' aria-invalid="true" autofocus'}>
</label>
<p id="hint" ${problem ? 'class="hint problem" role="alert"' : 'class="hint"'}>${escape(problem) || "The token you log in to quno with. ChatGPT does not get it."}</p>
<button name="decision" value="allow">Allow</button>
<button name="decision" value="deny" formnovalidate>Deny</button>
</form>`,
    status,
  );
}

const go_to = (location: string): Response => new Response(null, { status: 303, headers: { location, "cache-control": "no-store" } });

async function read_form(request: Request): Promise<FormData> {
  try {
    return await request.formData();
  } catch {
    throw new ApiError(400, "invalid_form", "The form did not arrive whole. Go back and try again.");
  }
}

async function answer(request: Request, url: URL, env: Env): Promise<Response> {
  const oauth = oauth_server(url.origin).getOAuthApi(env);
  const asked = await oauth.parseAuthRequest(request);
  const client = await oauth.describeConsent(asked);
  if (request.method === "GET") return approval_page(client);

  const form = await read_form(request);
  if (form.get("decision") !== "allow") return go_to(authorizationErrorRedirect(asked, "access_denied"));
  try {
    await limit_token_tries(request, env);
  } catch (error) {
    if (error instanceof ApiError) return approval_page(client, error.message, error.status);
    throw error;
  }
  if (!(await is_owner_token(String(form.get("password") ?? "").trim(), env))) return approval_page(client, "The token is wrong.", 401);

  const connection = new_connection();
  const { redirectTo } = await oauth.completeAuthorization({
    request: asked,
    userId: "owner",
    metadata: {},
    scope: [OAUTH_SCOPE],
    props: connection,
    revokeExistingGrants: true,
  });
  if (!(await connect(connection, env))) {
    throw new ApiError(
      409,
      "name_taken",
      "There is an agent named chatgpt with a token of its own, and it stays as it is. To connect ChatGPT here, first remove that agent with: bun run agent remove chatgpt",
    );
  }
  return go_to(redirectTo);
}

/**
 * Shows the page that asks the owner, and takes the answer. The page posts to its own address, so the request of the
 * client is checked again with the answer, and people who only open the page cannot fill the store.
 */
export async function serve_approval(request: Request, url: URL, env: Env): Promise<Response> {
  if (request.method === "POST") require_own_origin(request, url);
  // Before anything else, because errors in the rest of the request are sent to the redirect address.
  if (!is_client(url.searchParams.get("client_id")) || !is_chatgpt(url.searchParams.get("redirect_uri"))) {
    throw new ApiError(400, "refused_client", "Only ChatGPT can connect here.");
  }
  try {
    return await answer(request, url, env);
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) return go_to(error.redirectTo);
    if (error instanceof AuthorizationError) throw new ApiError(400, "refused_request", `The request is not valid: ${error.description}.`);
    if (error instanceof CimdFetchError) {
      throw new ApiError(400, "unknown_client", "quno could not check with chatgpt.com who is asking. Try again from ChatGPT.");
    }
    throw error;
  }
}
