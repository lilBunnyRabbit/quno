import { list_changes, save_changes } from "./changes";
import { list_hidden, set_hidden } from "./hidden";
import { serve_agent } from "./mcp";
import { ApiError, failure_reason, require_own_origin } from "./respond";
import { login, logout, logout_everywhere, require_session } from "./sessions";

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const route = `${request.method} ${url.pathname}`;

  if (url.pathname === "/mcp") return serve_agent(request, url, env);

  switch (route) {
    case "POST /api/login":
      require_own_origin(request, url);
      return login(request, env);
    case "POST /api/logout": {
      const session = await require_session(request, env);
      require_own_origin(request, url);
      return logout(session, env);
    }
    case "POST /api/logout-everywhere":
      await require_session(request, env);
      require_own_origin(request, url);
      return logout_everywhere(env);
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

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return await handle(request, env);
    } catch (error) {
      if (error instanceof ApiError) return error.respond();
      console.error(`${request.method} ${new URL(request.url).pathname} failed: ${failure_reason(error)}`);
      return new ApiError(500, "server_error", "Something went wrong on the server.").respond();
    }
  },
} satisfies ExportedHandler<Env>;
