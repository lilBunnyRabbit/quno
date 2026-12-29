import type { HiddenAnswer, HiddenChange } from "./api";
import { name_key } from "./project_name";
import { call, has_status, type Failure, type Sync } from "./sync.svelte";

/** The first spelling of each project, in the order given. */
function unique_names(names: readonly string[]): string[] {
  const by_key = new Map<string, string>();
  for (const name of names) {
    const key = name_key(name);
    if (key && !by_key.has(key)) by_key.set(key, name);
  }
  return [...by_key.values()];
}

/** What agents can see, for one visit to its screen. Holds only what the server has answered and stores nothing. */
export class HiddenProjects {
  /** Whether a request runs whose answer will be shown. */
  asking = $state(false);
  /** Whether a change waits for its answer. The screen starts no other one until then, so that answers cannot cross. */
  saving = $state(false);
  /** Why the last request failed, for the owner. */
  problem = $state("");
  private keys = $state.raw<ReadonlySet<string> | null>(null);
  private listed = $state.raw<string[]>([]);
  /** Whether the server has confirmed what `is_hidden` says. */
  readonly known = $derived.by(() => this.keys !== null && this.sync.login !== "out");
  /** What arrives later goes to the end and nothing leaves, so no switch moves under the finger. */
  readonly projects = $derived.by(() => unique_names([...this.listed, ...this.current()]));

  private latest = 0;
  private closed = false;

  constructor(
    private readonly sync: Pick<Sync, "login">,
    /** Names of the projects on this device, in the order to show them. */
    private readonly current: () => readonly string[],
  ) {}

  is_hidden(project: string): boolean {
    return this.keys?.has(name_key(project)) ?? false;
  }

  /** Does nothing during a change, which ends with a fresh answer itself. */
  async ask(): Promise<void> {
    if (!this.saving) await this.request("GET");
  }

  /** Returns whether the server has it this way now, or null when it did not say. Also after `close`. */
  async set(project: string, hidden: boolean): Promise<boolean | null> {
    this.saving = true;
    try {
      const keys = await this.request("POST", { project, hidden });
      return keys && keys.has(name_key(project)) === hidden;
    } finally {
      this.saving = false;
    }
  }

  /** Answers that are still on their way change nothing on the screen any more. A logout still counts. */
  close(): void {
    this.closed = true;
  }

  private async request(method: "GET" | "POST", change?: HiddenChange): Promise<ReadonlySet<string> | null> {
    const number = ++this.latest;
    const is_shown = () => number === this.latest && !this.closed;
    this.asking = true;
    try {
      const { hidden } = await call<HiddenAnswer>(method, "hidden", change);
      const keys = new Set(hidden.map(name_key));
      if (is_shown()) {
        this.listed = unique_names([...this.projects, ...hidden]);
        this.keys = keys;
        this.sync.login = "in";
        this.problem = "";
        this.asking = false;
      }
      return keys;
    } catch (error) {
      const logged_out = has_status(error, 401);
      // The change may have arrived all the same.
      if (method === "POST" && !logged_out) return await this.request("GET");
      if (logged_out && number === this.latest) this.sync.login = "out";
      if (is_shown()) {
        this.keys = null;
        this.problem = (error as Failure).message;
        this.asking = false;
      }
      return null;
    }
  }
}
