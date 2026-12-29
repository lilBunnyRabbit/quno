import { MAX_PROJECT, MAX_TEXT, type Fields, type State } from "./api";
import { change_ideas, read_ideas, type Idea, type Written } from "./db";
import { name_key } from "./project_name";
import { clean_name, find_project, list_projects } from "./projects";
import { saving } from "./saving.svelte";

const newest_first = (ideas: Idea[]): Idea[] => ideas.sort((a, b) => b.created - a.created);

/** The server would refuse it. The message tells the owner why. */
export class TooLong extends Error {}

function check_length({ text = "", project = "" }: Fields): void {
  const count = (value: number) => value.toLocaleString("en-GB");
  if (text.length > MAX_TEXT) {
    throw new TooLong(`Too long to save: ${count(text.length)} characters, at most ${count(MAX_TEXT)} fit in one idea.`);
  }
  if (project.length > MAX_PROJECT) throw new TooLong(`A project name can have at most ${MAX_PROJECT} characters.`);
}

/** An idea right before an edit, with what had arrived meanwhile, and right after it. */
export interface Edit {
  before: Idea;
  after: Idea;
  /** The idea was deleted elsewhere, and the new text brought it back. */
  revived?: boolean;
}

export interface Undone {
  undone: number;
  total: number;
}

/** Every change is written to the database first; a rejected call leaves the list as it was. */
export class IdeaStore {
  list = $state.raw<Idea[]>([]);
  readable = $state(true);
  /** Project names for the write screen. Only `load` and `refresh_recent` reorder it, so a save never moves a button. */
  recent = $state.raw<string[]>([]);
  readonly projects = $derived(list_projects(this.list));
  /** Called after each change that has to reach the server. */
  on_change: () => void = () => undefined;

  private loaded = false;
  private changes = 0;
  private asked_to_persist = false;

  async load(): Promise<void> {
    await this.refresh();
    this.refresh_recent();
  }

  /** Reads the ideas again without moving the project buttons. */
  async refresh(): Promise<void> {
    try {
      let changes: number;
      let ideas: Idea[];
      do {
        changes = this.changes;
        ideas = await read_ideas();
      } while (changes !== this.changes);
      this.list = newest_first(ideas);
      this.readable = this.loaded = true;
    } catch {
      this.readable = false;
    }
  }

  refresh_recent(): void {
    this.recent = this.projects.map((project) => project.name);
  }

  find(id: string): Idea | undefined {
    return this.list.find((idea) => idea.id === id);
  }

  async add(text: string, project: string): Promise<Idea> {
    // An unread list would let a name in another case become a second project.
    if (!this.loaded) await this.load();
    const now = Date.now();
    const fields = { text: text.trim(), project: this.resolve(project), created: now, updated: now };
    check_length(fields);
    const idea: Idea = { id: crypto.randomUUID(), ...fields, state: "new", note: "", state_by: null, state_at: null, revision: 0 };
    await this.change([idea.id], () => ({ idea, fields }));
    if (!this.asked_to_persist) {
      this.asked_to_persist = true;
      void globalThis.navigator?.storage?.persist?.().catch(() => false);
    }
    return idea;
  }

  /**
   * Saves only what differs from `seen`, the idea as the owner saw it, so what arrived meanwhile in other fields stays.
   * New text brings back an idea that was deleted elsewhere, also when this device has not heard of the delete yet.
   */
  async edit(seen: Idea, text: string, project: string, updated = Date.now()): Promise<Edit> {
    const fields: Fields = {};
    if (text.trim() !== seen.text) fields.text = text.trim();
    if (name_key(project) !== name_key(seen.project)) fields.project = this.resolve(project);
    if (fields.text === undefined && fields.project === undefined) return { before: seen, after: seen };
    check_length(fields);
    fields.updated = updated;
    const [{ before }] = await this.change([seen.id], (stored) => ({
      idea: { ...(stored ?? seen), ...fields },
      fields: stored && fields.text === undefined ? fields : { ...fields, deleted: false },
    }));
    return { before: before ?? seen, after: { ...(before ?? seen), ...fields }, revived: !before };
  }

  /**
   * Takes back what the edit wrote. A field that holds something newer by now stays, and so does a delete.
   * Returns how many fields the edit had changed and how many of them are undone.
   */
  async undo_edit({ before, after }: Edit): Promise<Undone> {
    const text = before.text !== after.text;
    const project = before.project !== after.project;
    const fields: Fields = {};
    await this.change([after.id], (stored) => {
      if (!stored) return undefined;
      if (text && stored.text === after.text) fields.text = before.text;
      if (project && name_key(stored.project) === name_key(after.project)) fields.project = before.project;
      if (fields.text === undefined && fields.project === undefined) return undefined;
      if (stored.updated === after.updated) fields.updated = before.updated;
      return { idea: { ...stored, ...fields }, fields };
    });
    return {
      undone: Number(fields.text !== undefined) + Number(fields.project !== undefined),
      total: Number(text) + Number(project),
    };
  }

  /** Deletes an idea right after it was added. Returns false when it has changed since: then it stays. */
  async undo_add(added: Idea): Promise<boolean> {
    let changed = false;
    await this.change([added.id], (stored) => {
      if (!stored) return undefined;
      changed =
        stored.text !== added.text || stored.state !== added.state || name_key(stored.project) !== name_key(added.project);
      return changed ? undefined : { idea: null, fields: { deleted: true } };
    });
    return !changed;
  }

  /** Returns the idea as it was, for `bring_back`. */
  async remove(id: string): Promise<Idea | undefined> {
    const [removed] = await this.change([id], (stored) => stored && { idea: null, fields: { deleted: true } });
    return removed?.before;
  }

  async bring_back(idea: Idea): Promise<void> {
    await this.change([idea.id], (stored) => ({ idea: stored ?? idea, fields: { deleted: false } }));
  }

  /**
   * The projects of the ideas do not count as updated. With `from`, ideas that got another state meanwhile keep it.
   * Returns the changed ideas as they were.
   */
  async set_state(ids: readonly string[], state: State, from?: State): Promise<Idea[]> {
    const state_at = Date.now();
    const written = await this.change(ids, (stored) =>
      stored && stored.state !== state && (!from || stored.state === from)
        ? { idea: { ...stored, state, state_by: "owner", state_at }, fields: { state } }
        : undefined,
    );
    return written.flatMap(({ before }) => before ?? []);
  }

  /** Gives each idea the state it has in `before`. One whose state was set again since `state` was set keeps it. */
  async undo_state(before: readonly Idea[], state: State): Promise<Undone> {
    const earlier = new Map(before.map((idea) => [idea.id, idea.state]));
    const state_at = Date.now();
    const written = await this.change([...earlier.keys()], (stored, id) => {
      if (stored?.state !== state || stored.state_by !== "owner") return undefined;
      const fields = { state: earlier.get(id) };
      return { idea: { ...stored, state: earlier.get(id)!, state_at }, fields };
    });
    return { undone: written.length, total: before.length };
  }

  private resolve(project: string): string {
    return find_project(this.projects, project)?.name ?? clean_name(project);
  }

  private async change(...args: Parameters<typeof change_ideas>): ReturnType<typeof change_ideas> {
    const written = await saving.during(change_ideas(...args));
    if (written.length) {
      this.show(written);
      this.on_change();
    }
    // Something was skipped, so another window may have been first and the list here is old.
    if (written.length < args[0].length) await this.refresh();
    return written;
  }

  private show(written: readonly Written[]): void {
    const ids = new Set(written.map(({ id }) => id));
    this.changes++;
    this.list = newest_first([...written.flatMap(({ after }) => after ?? []), ...this.list.filter(({ id }) => !ids.has(id))]);
  }
}

export const ideas = new IdeaStore();
