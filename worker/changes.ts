import { clean_name, name_key } from "../src/lib/project_name";
import { ApiError, is_object, read_json, respond } from "./respond";

const MAX_CHANGES = 100;
const MAX_TEXT = 50_000;
const MAX_PROJECT = 80;
const PAGE_SIZE = 100;
const STATES = ["new", "in_progress", "done", "dropped"] as const;

type State = (typeof STATES)[number];

/** Only the changed fields are set. */
interface Change {
  change_id: string;
  id: string;
  text?: string;
  project?: string;
  created?: number;
  updated?: number;
  state?: State;
  deleted?: boolean;
}

interface IdeaRow {
  id: string;
  text: string;
  project: string;
  created: number;
  updated: number;
  state: State;
  note: string;
  state_by: string | null;
  state_at: number | null;
  revision: number;
  deleted_at: number | null;
  seq: number;
}

const is_id = (value: unknown): boolean => typeof value === "string" && /^[\w-]{1,64}$/.test(value);
const is_time = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0;

const FIELDS: Record<keyof Change, { valid: (value: unknown) => boolean; rule: string }> = {
  change_id: { valid: is_id, rule: "must be 1 to 64 letters, digits, - or _" },
  id: { valid: is_id, rule: "must be 1 to 64 letters, digits, - or _" },
  text: {
    valid: (value) => typeof value === "string" && value.trim() !== "" && value.length <= MAX_TEXT,
    rule: `must be text of 1 to ${MAX_TEXT} characters`,
  },
  project: {
    valid: (value) => typeof value === "string" && clean_name(value).length <= MAX_PROJECT,
    rule: `must be text of at most ${MAX_PROJECT} characters`,
  },
  created: { valid: is_time, rule: "must be a time in milliseconds" },
  updated: { valid: is_time, rule: "must be a time in milliseconds" },
  state: { valid: (value) => STATES.includes(value as State), rule: `must be one of ${STATES.join(", ")}` },
  deleted: { valid: (value) => typeof value === "boolean", rule: "must be true or false" },
};

const invalid = (message: string): ApiError => new ApiError(422, "invalid_changes", message);

function parse_change(value: unknown, index: number): Change {
  const at = `changes[${index}]`;
  if (!is_object(value)) throw invalid(`${at} must be an object.`);
  if (Object.keys(value).some((key) => !Object.hasOwn(FIELDS, key))) throw invalid(`${at} has an unknown field.`);
  for (const [name, { valid, rule }] of Object.entries(FIELDS)) {
    const required = name === "change_id" || name === "id";
    if ((required || Object.hasOwn(value, name)) && !valid(value[name])) throw invalid(`${at}.${name} ${rule}.`);
  }
  return value as unknown as Change;
}

function parse_changes(body: unknown): Change[] {
  const changes = is_object(body) ? body.changes : undefined;
  if (!Array.isArray(changes) || changes.length < 1 || changes.length > MAX_CHANGES) {
    throw invalid(`changes must be a list of 1 to ${MAX_CHANGES} changes.`);
  }
  return changes.map(parse_change);
}

const NOT_APPLIED = "NOT EXISTS (SELECT 1 FROM applied_changes WHERE id = ?1)";
// Deleted ideas count too: Undo must not bring back a second spelling.
const FIRST_SPELLING = "(SELECT project FROM ideas WHERE project_key = ?5 LIMIT 1)";

const UPDATE_IDEA = `UPDATE ideas SET
    text = coalesce(?3, text),
    project = coalesce(${FIRST_SPELLING}, ?4, project),
    project_key = coalesce(?5, project_key),
    created = coalesce(?6, created),
    updated = coalesce(?7, updated),
    state = coalesce(?8, state),
    state_by = iif(?8 IS NULL, state_by, 'owner'),
    state_at = iif(?8 IS NULL, state_at, ?10),
    revision = revision + (?8 IS NOT NULL AND ?8 <> state),
    deleted_at = CASE ?9 WHEN 1 THEN coalesce(deleted_at, ?10) WHEN 0 THEN NULL ELSE deleted_at END,
    seq = (SELECT max(seq) + 1 FROM ideas)
  WHERE id = ?2 AND ${NOT_APPLIED}`;

// A missing text breaks its NOT NULL rule, which takes back the whole batch.
const INSERT_IDEA = `INSERT INTO ideas (id, text, project, project_key, created, updated, state, state_by, state_at, deleted_at, seq)
  SELECT ?2, ?3, coalesce(${FIRST_SPELLING}, ?4, ''), coalesce(?5, ''), coalesce(?6, ?10), coalesce(?7, ?10),
    coalesce(?8, 'new'), iif(?8 IS NULL, NULL, 'owner'), iif(?8 IS NULL, NULL, ?10), iif(?9 = 1, ?10, NULL),
    (SELECT coalesce(max(seq), 0) + 1 FROM ideas)
  WHERE NOT EXISTS (SELECT 1 FROM ideas WHERE id = ?2) AND ${NOT_APPLIED}`;

const MARK_APPLIED = "INSERT INTO applied_changes (id, applied_at) VALUES (?, ?) ON CONFLICT DO NOTHING";

/** Applies all changes or none. Everything is decided inside one transaction, so requests at the same time cannot mix. */
export async function save_changes(request: Request, env: Env): Promise<Response> {
  const changes = parse_changes(await read_json(request));
  const now = Date.now();
  const [update, insert, mark] = [UPDATE_IDEA, INSERT_IDEA, MARK_APPLIED].map((sql) => env.DB.prepare(sql));

  const statements = changes.flatMap(({ change_id, id, text, project, created, updated, state, deleted }) => {
    const name = project === undefined ? null : clean_name(project);
    const values = [
      change_id,
      id,
      text ?? null,
      name,
      name === null ? null : name_key(name),
      created ?? null,
      updated ?? null,
      state ?? null,
      deleted === undefined ? null : Number(deleted),
      now,
    ];
    return [update.bind(...values), insert.bind(...values), mark.bind(change_id, now)];
  });

  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (error instanceof Error && error.message.includes("NOT NULL constraint failed: ideas.text")) {
      throw invalid("The first change for an idea must carry its text.");
    }
    throw error;
  }
  return respond({ ok: true });
}

export async function list_changes(url: URL, env: Env): Promise<Response> {
  const since = url.searchParams.get("since") ?? "0";
  if (!/^\d{1,15}$/.test(since)) throw new ApiError(400, "invalid_since", "since must be the seq of the last answer.");

  const { results } = await env.DB.prepare(
    `SELECT id, text, project, created, updated, state, note, state_by, state_at, revision, deleted_at, seq
    FROM ideas WHERE seq > ? ORDER BY seq LIMIT ?`,
  )
    .bind(Number(since), PAGE_SIZE + 1)
    .all<IdeaRow>();
  const ideas = results.slice(0, PAGE_SIZE);
  return respond({ ideas, seq: ideas.at(-1)?.seq ?? Number(since), more: results.length > PAGE_SIZE });
}
