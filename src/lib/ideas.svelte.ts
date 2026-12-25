import { delete_idea, put_idea, read_ideas, type Idea } from "./db";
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

  async add(text: string, project: string): Promise<Idea> {
    // An unread list would let a name in another case become a second project.
    if (!this.loaded) await this.load();
    const now = Date.now();
    const idea = { id: crypto.randomUUID(), text: text.trim(), project: this.resolve(project), created: now, updated: now };
    await this.put(idea);
    if (!this.asked_to_persist) {
      this.asked_to_persist = true;
      void globalThis.navigator?.storage?.persist?.().catch(() => false);
    }
    return idea;
  }

  async edit(id: string, text: string, project: string): Promise<void> {
    const idea = this.find(id);
    if (!idea) throw new Error("The idea no longer exists");
    const next = { ...idea, text: text.trim(), project: this.resolve(project) };
    if (next.text === idea.text && next.project === idea.project) return;
    await this.put({ ...next, updated: Date.now() });
  }

  async remove(id: string): Promise<void> {
    await delete_idea(id);
    this.replace(this.list.filter((idea) => idea.id !== id));
  }

  restore(idea: Idea): Promise<void> {
    return this.put(idea);
  }

  private resolve(project: string): string {
    return find_project(this.projects, project)?.name ?? clean_name(project);
  }

  private async put(idea: Idea): Promise<void> {
    await put_idea(idea);
    this.replace(newest_first([idea, ...this.list.filter(({ id }) => id !== idea.id)]));
  }

  private replace(list: Idea[]): void {
    this.changes++;
    this.list = list;
  }
}

export const ideas = new IdeaStore();
