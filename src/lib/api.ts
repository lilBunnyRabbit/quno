/** What the app and the Worker have to agree on. */
export const MAX_CHANGES = 100;
export const MAX_TEXT = 50_000;
export const MAX_PROJECT = 80;
export const STATES = ["new", "in_progress", "done", "dropped"] as const;

export type State = (typeof STATES)[number];

export interface Idea {
  id: string;
  text: string;
  /** Empty when the idea has no project. */
  project: string;
  created: number;
  /** Last time the idea was added, edited or moved. */
  updated: number;
  state: State;
  note: string;
  /** Who set the state last, null when nobody has. */
  state_by: string | null;
  state_at: number | null;
  /** Counts changes of state and note on the server. 0 until the server has answered with the idea. */
  revision: number;
}

export interface ServerIdea extends Idea {
  deleted_at: number | null;
  /** Position in the server's order of changes. */
  seq: number;
}

/** Only the changed fields are set. */
export interface Fields {
  text?: string;
  project?: string;
  created?: number;
  updated?: number;
  state?: State;
  /** False brings a deleted idea back. */
  deleted?: boolean;
}

export interface Change extends Fields {
  change_id: string;
  id: string;
}

export interface ChangesPage {
  ideas: ServerIdea[];
  seq: number;
  more: boolean;
}

export interface HiddenChange {
  /** Empty for the ideas without a project. */
  project: string;
  hidden: boolean;
}

export interface HiddenAnswer {
  /** Names of the projects that agents cannot see, with an empty one for the ideas without a project. */
  hidden: string[];
}
