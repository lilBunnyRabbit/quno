import { serve_agent_api } from "./agent_api";
import { error_page, serve_approval } from "./approval";
import { list_changes, save_changes } from "./changes";
import { list_hidden, set_hidden } from "./hidden";
import { serve_agent } from "./mcp";
import { oauth_server, resource_metadata, RESOURCE_METADATA_PATH } from "./oauth";
import { ApiError, failure_reason, require_own_origin } from "./respond";
import { login, logout, logout_everywhere, require_session } from "./sessions";

async function handle(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const route = `${request.method} ${url.pathname}`;

  if (url.pathname === "/mcp") return serve_agent(request, url, env);
  if (url.pathname.startsWith("/agent/")) return serve_agent_api(request, url, env);

  switch (route) {
    case "GET /authorize":
    case "POST /authorize":
      return serve_approval(request, url, env);
    case "GET /.well-known/oauth-authorization-server":
    case "POST /oauth/token":
      return oauth_server(url.origin).fetch(request, env, ctx);
    case `GET ${RESOURCE_METADATA_PATH}`:
      return resource_metadata(url.origin);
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
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    try {
      return await handle(request, url, env, ctx);
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError(500, "server_error", "Something went wrong on the server.");
      if (failure !== error) console.error(`${request.method} ${url.pathname} failed: ${failure_reason(error)}`);
      return url.pathname === "/authorize" ? error_page(failure) : failure.respond();
    }
  },
} satisfies ExportedHandler<Env>;
