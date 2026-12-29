import { list_changes, save_changes } from "./changes";
import { list_hidden, set_hidden } from "./hidden";
import { ApiError } from "./respond";
import { login, logout, require_session } from "./sessions";

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const route = `${request.method} ${url.pathname}`;

  switch (route) {
    case "POST /api/login":
      require_own_origin(request, url);
      return login(request, env);
    case "POST /api/logout": {
      const session = await require_session(request, env);
      require_own_origin(request, url);
      return logout(session, env);
    }
    case "POST /api/changes":
      await require_session(request, env);
      require_own_origin(request, url);
      return save_changes(request, env);
    case "GET /api/changes":
      await require_session(request, env);
      return list_changes(url, env);
    case "GET /api/hidden":
      await require_session(request, env);
      return list_hidden(env);
    case "POST /api/hidden":
      await require_session(request, env);
      require_own_origin(request, url);
      return set_hidden(request, env);
    default:
      throw new ApiError(404, "not_found", "There is nothing at this address.");
  }
}

/** The session cookie is also sent from the owner's other workers.dev apps, which count as the same site. */
function require_own_origin(request: Request, url: URL): void {
  if (request.headers.get("origin") !== url.origin) {
    throw new ApiError(403, "wrong_origin", "Changes are accepted only from the app itself.");
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return await handle(request, env);
    } catch (error) {
      if (error instanceof ApiError) return error.respond();
      // Other messages can quote the request, and with it an idea. D1 names only tables and columns.
      const reason = error instanceof Error && error.message.startsWith("D1_ERROR") ? error.message : "unexpected error";
      console.error(`${request.method} ${new URL(request.url).pathname} failed: ${reason}`);
      return new ApiError(500, "server_error", "Something went wrong on the server.").respond();
    }
  },
} satisfies ExportedHandler<Env>;
