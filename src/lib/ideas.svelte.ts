import { change_ideas, delete_idea, is_sent, put_idea, read_ideas, type Idea } from "./db";
import { clean_name, find_project, list_projects } from "./projects";

const newest_first = (ideas: Idea[]): Idea[] => ideas.sort((a, b) => b.created - a.created);

/** Every change is written to the database first; a rejected call leaves the list as it was. */
export class IdeaStore {
  list = $state.raw<Idea[]>([]);
  readable = $state(true);
  /** Project names for the write screen. Only `load` and `refresh_recent` reorder it, so a save never moves a button. */
  recent = $state.raw<string[]>([]);
  readonly projects = $derived(list_projects(this.list));

  private loaded = false;
  private changes = 0;
  private asked_to_persist = false;

  async load(): Promise<void> {
    const changes = this.changes;
    try {
      const ideas = await read_ideas();
      if (changes === this.changes) this.list = newest_first(ideas);
      this.readable = this.loaded = true;
    } catch {
      this.readable = false;
    }
    this.refresh_recent();
  }

  refresh_recent(): void {
    this.recent = this.projects.map((project) => project.name);
  }

  find(id: string): Idea | undefined {
    return this.list.find((idea) => idea.id === id);
  }

  in_view(sent: boolean): Idea[] {
    return this.list.filter((idea) => is_sent(idea) === sent);
  }

  async add(text: string, project: string): Promise<Idea> {
    // An unread list would let a name in another case become a second project.
    if (!this.loaded) await this.load();
    const now = Date.now();
    const idea = { id: crypto.randomUUID(), text: text.trim(), project: this.resolve(project), created: now, updated: now };
    await put_idea(idea);
    this.show([idea]);
    if (!this.asked_to_persist) {
      this.asked_to_persist = true;
      void globalThis.navigator?.storage?.persist?.().catch(() => false);
    }
    return idea;
  }

  async edit(id: string, text: string, project: string): Promise<void> {
    const idea = this.find(id);
    if (!idea) throw new Error("The idea no longer exists");
    const next = { text: text.trim(), project: this.resolve(project) };
    if (next.text === idea.text && next.project === idea.project) return;
    const updated = Date.now();
    this.show(await change_ideas([id], (stored = idea) => ({ ...stored, ...next, updated })));
  }

  async remove(id: string): Promise<void> {
    await delete_idea(id);
    this.replace(this.list.filter((idea) => idea.id !== id));
  }

  /** Marks ideas as sent, or as new again without a time. Their projects do not count as updated. */
  async set_sent(ids: readonly string[], sent?: number): Promise<void> {
    this.show(await change_ideas(ids, (stored) => stored && { ...stored, sent }));
  }

  /** Undoes a delete or an edit. An idea that is still there keeps its sent state, which has its own Undo. */
  async restore(idea: Idea): Promise<void> {
    this.show(await change_ideas([idea.id], (stored) => ({ ...idea, sent: (stored ?? idea).sent })));
  }

  private resolve(project: string): string {
    return find_project(this.projects, project)?.name ?? clean_name(project);
  }

  private show(written: Idea[]): void {
    const ids = new Set(written.map(({ id }) => id));
    this.replace(newest_first([...written, ...this.list.filter(({ id }) => !ids.has(id))]));
  }

  private replace(list: Idea[]): void {
    this.changes++;
    this.list = list;
  }
}

export const ideas = new IdeaStore();
