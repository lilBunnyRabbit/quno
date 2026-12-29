import { STATES, type Idea, type State } from "../src/lib/api";
import { name_key } from "../src/lib/project_name";
import { search_ideas } from "../src/lib/search";
import { ApiError } from "./respond";

export const PAGE_SIZE = 20;
/** Longer texts are cut in lists. */
export const SHORT_TEXT = 500;
/** Ideas read from the database at once. */
const BATCH_SIZE = 100;
/** The last time that a Date can hold. The app may send later ones. */
const MAX_TIME = 8.64e15;

/** Every query for agents needs this: to them, hidden and deleted ideas do not exist. */
const VISIBLE = "deleted_at IS NULL AND project_key NOT IN (SELECT project_key FROM hidden_projects)";

const COUNT_IDEAS = `SELECT min(project) AS project, state, count(*) AS count FROM ideas
  WHERE ${VISIBLE} GROUP BY project_key, state ORDER BY project_key`;

const LIST_IDEAS = `SELECT id, text, project, state, created FROM ideas
  WHERE ${VISIBLE} AND (?1 IS NULL OR project_key = ?1) AND (?2 IS NULL OR state = ?2)
    AND (?3 IS NULL OR (created, id) < (?3, ?4))
  ORDER BY created DESC, id DESC LIMIT ${BATCH_SIZE}`;

const GET_IDEA = `SELECT id, text, project, created, updated, state, note, state_by, state_at, revision FROM ideas
  WHERE id = ? AND ${VISIBLE}`;

const SET_STATE = `UPDATE ideas SET
    state = ?3,
    note = coalesce(?4, note),
    state_by = ?5,
    state_at = ?6,
    revision = revision + 1,
    seq = (SELECT max(seq) + 1 FROM ideas)
  WHERE id = ?1 AND revision = ?2 AND ${VISIBLE}
  RETURNING id, state, note, revision`;

type Counts = Record<State, number>;
type ListedIdea = Pick<Idea, "id" | "text" | "project" | "state" | "created">;
type Position = Pick<Idea, "created" | "id">;

export interface ListFilter {
  /** Empty for the ideas without a project. */
  project?: string;
  state?: State;
  search?: string;
  cursor?: string;
}

export interface StateChange {
  id: string;
  state: State;
  revision: number;
  note?: string;
}

const time = (value: number): string => new Date(Math.min(value, MAX_TIME)).toISOString();

const no_counts = (): Counts => Object.fromEntries(STATES.map((state) => [state, 0])) as Counts;

export async function list_projects(env: Env): Promise<object> {
  const { results } = await env.DB.prepare(COUNT_IDEAS).all<{ project: string; state: State; count: number }>();
  const projects = new Map<string, Counts>();
  for (const { project, state, count } of results) {
    const counts = projects.get(project) ?? no_counts();
    counts[state] = count;
    projects.set(project, counts);
  }
  const without_project = projects.get("") ?? no_counts();
  projects.delete("");
  return { projects: [...projects].map(([project, ideas]) => ({ project, ideas })), without_project };
}

function parse_cursor(cursor: string): Position {
  const [, created, id] = cursor.match(/^(\d{1,16})_([\w-]{1,64})$/) ?? [];
  if (!id) throw new ApiError(422, "invalid_cursor", "cursor must be the next_cursor of the last answer.");
  return { created: Number(created), id };
}

function list_entry({ id, text, project, state, created }: ListedIdea): object {
  const shortened = text.length > SHORT_TEXT;
  return {
    id,
    project,
    state,
    created: time(created),
    // Half of a character that takes two units, such as an emoji, must not stay at the end.
    text: shortened ? text.slice(0, SHORT_TEXT).replace(/[\uD800-\uDBFF]$/, "") : text,
    ...(shortened && { shortened }),
  };
}

export async function list_ideas({ project, state, search = "", cursor }: ListFilter, env: Env): Promise<object> {
  const list = env.DB.prepare(LIST_IDEAS);
  const key = project === undefined ? null : name_key(project);
  const found: ListedIdea[] = [];
  let after = cursor === undefined ? undefined : parse_cursor(cursor);
  let batch: ListedIdea[];
  do {
    batch = (await list.bind(key, state ?? null, after?.created ?? null, after?.id ?? null).all<ListedIdea>()).results;
    // SQLite ignores case only for A to Z, so the text is compared here, with the search of the app.
    found.push(...search_ideas(batch, search));
    after = batch.at(-1);
  } while (batch.length === BATCH_SIZE && found.length <= PAGE_SIZE);

  const page = found.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return { ideas: page.map(list_entry), ...(last && found.length > PAGE_SIZE && { next_cursor: `${last.created}_${last.id}` }) };
}

async function read_idea(id: string, env: Env): Promise<Idea> {
  const idea = await env.DB.prepare(GET_IDEA).bind(id).first<Idea>();
  if (!idea) throw new ApiError(404, "not_found", "There is no idea with this id.");
  return idea;
}

export async function get_idea(id: string, env: Env): Promise<object> {
  const { created, updated, state_at, ...idea } = await read_idea(id, env);
  return { ...idea, created: time(created), updated: time(updated), state_at: state_at === null ? null : time(state_at) };
}

export async function set_idea_state({ id, state, revision, note }: StateChange, agent: string, env: Env): Promise<object> {
  const changed = await env.DB.prepare(SET_STATE).bind(id, revision, state, note ?? null, agent, Date.now()).first();
  if (changed) return changed;
  const current = await read_idea(id, env);
  throw new ApiError(
    409,
    "old_revision",
    `Nothing changed, because the revision is not the current one. The idea is now ${current.state} at revision ${current.revision}. Read it again with get_idea, then decide.`,
  );
}
