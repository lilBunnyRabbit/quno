import { MAX_PROJECT, type HiddenAnswer, type HiddenChange } from "../src/lib/api";
import { clean_name, name_key } from "../src/lib/project_name";
import { ApiError, is_object, read_json, respond } from "./respond";

const LIST_HIDDEN = "SELECT project FROM hidden_projects ORDER BY project_key";

// Takes the spelling of the ideas when there are any.
const HIDE = `INSERT INTO hidden_projects (project_key, project)
  VALUES (?1, coalesce((SELECT project FROM ideas WHERE project_key = ?1 LIMIT 1), ?2)) ON CONFLICT DO NOTHING`;
const SHOW = "DELETE FROM hidden_projects WHERE project_key = ?1";

const answer = (rows: { project: string }[]): Response =>
  respond({ hidden: rows.map(({ project }) => project) } satisfies HiddenAnswer);

const invalid = (message: string): ApiError => new ApiError(422, "invalid_hidden", message);

function parse_change(body: unknown): HiddenChange {
  if (!is_object(body)) throw invalid("The request must be an object.");
  const { project, hidden, ...unknown } = body;
  if (Object.keys(unknown).length) throw invalid("The request has an unknown field.");
  if (typeof project !== "string" || clean_name(project).length > MAX_PROJECT) {
    throw invalid(`project must be text of at most ${MAX_PROJECT} characters.`);
  }
  if (typeof hidden !== "boolean") throw invalid("hidden must be true or false.");
  return { project: clean_name(project), hidden };
}

export async function list_hidden(env: Env): Promise<Response> {
  return answer((await env.DB.prepare(LIST_HIDDEN).all<{ project: string }>()).results);
}

export async function set_hidden(request: Request, env: Env): Promise<Response> {
  const { project, hidden } = parse_change(await read_json(request));
  const key = name_key(project);
  const change = hidden ? env.DB.prepare(HIDE).bind(key, project) : env.DB.prepare(SHOW).bind(key);
  const [, list] = await env.DB.batch<{ project: string }>([change, env.DB.prepare(LIST_HIDDEN)]);
  return answer(list.results);
}
