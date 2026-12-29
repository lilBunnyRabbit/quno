const HEADERS = { "cache-control": "no-store" };

export const respond = (body: object, headers: Record<string, string> = {}): Response =>
  Response.json(body, { headers: { ...HEADERS, ...headers } });

/** Thrown to answer with an error. The message is sent to the client, so it must never contain what an idea says. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }

  respond(): Response {
    return Response.json({ error: { code: this.code, message: this.message } }, { status: this.status, headers: { ...HEADERS, ...this.headers } });
  }
}

/** The session cookie is also sent from the owner's other workers.dev apps, which count as the same site. */
export function require_own_origin(request: Request, url: URL): void {
  if (request.headers.get("origin") !== url.origin) {
    throw new ApiError(403, "wrong_origin", "Requests with the Origin header of another website are refused.");
  }
}

/** What the log may say about an error. Other messages can quote the request, and with it an idea. D1 names only tables and columns. */
export const failure_reason = (error: unknown): string =>
  error instanceof Error && error.message.startsWith("D1_ERROR") ? error.message : "unexpected error";

export async function read_json(request: Pick<Body, "json">): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, "invalid_json", "The request body is not valid JSON.");
  }
}

export const is_object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
