const HEADERS = { "cache-control": "no-store" };

export const respond = (body: object, headers: Record<string, string> = {}): Response =>
  Response.json(body, { headers: { ...HEADERS, ...headers } });

/** Thrown to answer with an error. The message is sent to the client, so it must never contain what an idea says. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }

  respond(): Response {
    return Response.json({ error: { code: this.code, message: this.message } }, { status: this.status, headers: HEADERS });
  }
}

export async function read_json(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, "invalid_json", "The request body is not valid JSON.");
  }
}

export const is_object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
