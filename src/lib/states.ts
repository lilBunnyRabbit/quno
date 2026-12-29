import CheckCircleIcon from "phosphor-svelte/lib/CheckCircleIcon";
import CircleHalfIcon from "phosphor-svelte/lib/CircleHalfIcon";
import CircleIcon from "phosphor-svelte/lib/CircleIcon";
import XCircleIcon from "phosphor-svelte/lib/XCircleIcon";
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

/** `ink` colors the icon next to plain text, `fill` a whole label. Every state has its own shape, so color is never the only sign. */
export const STATE_LOOKS = {
  new: { icon: CircleIcon, weight: "bold", ink: "text-state-new", fill: "bg-state-new text-background-darkest" },
  in_progress: {
    icon: CircleHalfIcon,
    weight: "fill",
    ink: "text-state-in-progress",
    fill: "bg-state-in-progress text-background-darkest",
  },
  done: { icon: CheckCircleIcon, weight: "fill", ink: "text-state-done", fill: "bg-state-done text-background-darkest" },
  dropped: { icon: XCircleIcon, weight: "bold", ink: "text-state-dropped", fill: "bg-background-lightest text-foreground" },
} as const satisfies Record<State, object>;

/** `null` as the project stands for every project, an empty string for the ideas without one. */
export const ideas_in = (ideas: readonly Idea[], view: View, project: string | null = null): Idea[] =>
  ideas.filter((idea) => (view === "all" || idea.state === view) && (project === null || idea.project === project));
