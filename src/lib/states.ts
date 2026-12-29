import { STATES, type State } from "./api";
import type { Idea } from "./db";

/** What a list shows: the ideas in one state, or all of them. */
export type View = State | "all";

export const VIEWS: readonly View[] = [...STATES, "all"];

/** The names on screen. */
export const VIEW_NAMES: Record<View, string> = {
  new: "New",
  in_progress: "In progress",
  done: "Done",
  dropped: "Dropped",
  all: "All",
};

/** `null` as the project stands for every project, an empty string for the ideas without one. */
export const ideas_in = (ideas: readonly Idea[], view: View, project: string | null = null): Idea[] =>
  ideas.filter((idea) => (view === "all" || idea.state === view) && (project === null || idea.project === project));
