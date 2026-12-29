import * as z from "zod";
import { STATES } from "../src/lib/api";

export const PAGE_SIZE = 20;
/** Longer texts are cut in lists. */
export const SHORT_TEXT = 500;
export const MAX_BODY_BYTES = 64 * 1024;
const MAX_NOTE = 500;
const MAX_SEARCH = 200;

const id = z.string().describe("The idea's id");

export const NO_INPUT = z.strictObject({});

export const LIST_IDEAS_INPUT = z.strictObject({
  project: z.string().optional().describe("Only this project. Empty for the ideas without a project."),
  state: z.enum(STATES).optional().describe("Only this state"),
  search: z.string().max(MAX_SEARCH).optional().describe("Only ideas whose text has all of these words"),
  cursor: z.string().optional().describe("next_cursor of the last answer, for the next page with the same filters"),
});

export const GET_IDEA_INPUT = z.strictObject({ id });

export const SET_IDEA_STATE_INPUT = z.strictObject({
  id,
  state: z.enum(STATES),
  revision: z.int().positive().describe("The idea's revision when you last read it"),
  note: z.string().trim().max(MAX_NOTE).optional().describe("One line about the result. Left out: the old note stays. Empty: it is cleared."),
});

/** The plain API. Its actions have the names of the MCP tools, and openapi.yaml describes them. */
export const ROUTES = {
  "/agent/projects": { method: "GET", action: "list_projects" },
  "/agent/ideas": { method: "GET", action: "list_ideas" },
  "/agent/ideas/{id}": { method: "GET", action: "get_idea" },
  "/agent/ideas/{id}/state": { method: "POST", action: "set_idea_state" },
} as const;
