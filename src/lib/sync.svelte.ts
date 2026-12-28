import { MAX_CHANGES, type ChangesPage } from "./api";
import { forget_waiting, read_seq, read_waiting, refuse_waiting, retry_refused, store_answer, type Waiting } from "./db";
import { ideas, type IdeaStore } from "./ideas.svelte";

const TIMEOUT_MS = 30_000;
const FIRST_RUN_MS = 3000;
/** Keeps a request small enough to finish on a slow connection. */
const MAX_BATCH_TEXT = 500_000;

const NO_CONNECTION = "Can't reach the server.";
const SERVER_PROBLEM = "The server has a problem.";

/** The message is shown to the owner. */
class Failure extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

async function call<T>(method: "GET" | "POST", path: string, body?: object): Promise<T> {
  let response: Response;
  let answer: unknown;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      body: body && JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    answer = await response.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return undefined;
      throw error;
    });
  } catch {
    throw new Failure(NO_CONNECTION);
  }
  if (response.ok && answer) return answer as T;
  const { error } = (answer ?? {}) as { error?: { message: string } };
  throw new Failure(error?.message ?? SERVER_PROBLEM, error && response.status);
}

const has_status = (error: unknown, ...statuses: number[]): error is Failure =>
  error instanceof Failure && error.status !== undefined && statuses.includes(error.status);

function next_batch(waiting: readonly Waiting[], limit: number): Waiting[] {
  let text = 0;
  const end = waiting.findIndex(({ change }, index) => {
    text += change.text?.length ?? 0;
    return index === limit || (index > 0 && text > MAX_BATCH_TEXT);
  });
  return waiting.slice(0, end < 0 ? undefined : end);
}

/** Exchanges changes with the server. The app never waits for it: everything is saved on the device first. */
export class Sync {
  /** Unknown until the server has answered, because the page cannot read the session cookie. */
  login = $state<"unknown" | "in" | "out">("unknown");
  /** How many changes were still unsent after the last run, so a save that is sent right away shows nothing. */
  waiting = $state(0);
  /** Why the last run failed, for the owner. */
  problem = $state("");
  private refused_changes = $state.raw<Waiting[]>([]);
  private unsent = $state.raw<ReadonlySet<string>>(new Set());
  /** Changes the server did not accept, by idea. */
  readonly refused = $derived(
    this.refused_changes.flatMap(({ change, refused = "" }) => {
      const idea = this.ideas.find(change.id);
      return idea ? [{ idea, reason: refused }] : [];
    }),
  );
  /** Ideas that the server does not have, so this device holds the only copy. */
  readonly only_here = $derived.by(() => this.ideas.list.filter(({ id }) => this.unsent.has(id)));

  private running?: Promise<void>;
  private again = false;

  constructor(private readonly ideas: IdeaStore) {}

  start(): void {
    this.ideas.on_change = () => void this.run();
    addEventListener("online", () => void this.run());
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) void this.run();
    });
    void this.run();
  }

  /** One run at a time, also across windows. A call during a run makes it go round once more. */
  run(): Promise<void> {
    this.again = true;
    this.running ??= this.repeat();
    return this.running;
  }

  /** Returns why it failed, or an empty string. */
  async log_in(token: string): Promise<string> {
    try {
      await call("POST", "login", { token: token.trim() });
    } catch (error) {
      if (has_status(error, 401)) return "This token is wrong.";
      if (has_status(error, 429)) return "Too many attempts. Wait a minute, then try again.";
      return `${(error as Failure).message} Try again later.`;
    }
    this.login = "in";
    this.problem = "";
    // The screen that comes next then has the projects from the server, unless they take long.
    await Promise.race([this.run(), new Promise((resolve) => setTimeout(resolve, FIRST_RUN_MS))]);
    return "";
  }

  /** Returns why it failed, or an empty string. The ideas stay on the device. */
  async log_out(): Promise<string> {
    try {
      await call("POST", "logout");
    } catch (error) {
      if (!has_status(error, 401)) return `${(error as Failure).message} You are still logged in.`;
    }
    this.login = "out";
    void this.run();
    return "";
  }

  async retry(): Promise<void> {
    await retry_refused();
    await this.run();
  }

  private async repeat(): Promise<void> {
    try {
      while (this.again) {
        this.again = false;
        await navigator.locks.request("quno.sync", () => this.exchange());
      }
    } finally {
      this.running = undefined;
    }
  }

  private async exchange(): Promise<void> {
    try {
      this.unsent = this.find_unsent(await read_waiting());
      await this.send();
      await this.receive();
      this.login = "in";
      this.problem = "";
    } catch (error) {
      if (has_status(error, 401)) this.login = "out";
      this.problem = error instanceof Failure ? error.message : "This device can't read or save its ideas.";
    }
    // Always, because another window may have received ideas that this one will not get again.
    await this.ideas.refresh();
    try {
      const waiting = await read_waiting();
      this.unsent = this.find_unsent(waiting);
      this.refused_changes = waiting.filter(({ refused }) => refused !== undefined);
      this.waiting = waiting.length - this.refused_changes.length;
    } catch {
      // The write screen already says that the storage cannot be read.
    }
  }

  /** Only the change that adds an idea carries its `created` time. */
  private find_unsent(waiting: readonly Waiting[]): ReadonlySet<string> {
    return new Set(waiting.filter(({ change }) => change.created !== undefined).map(({ change }) => change.id));
  }

  /** The server applies a request completely or not at all, so a refused one is cut down until the bad change is alone. */
  private async send(): Promise<void> {
    let limit = MAX_CHANGES;
    for (;;) {
      const waiting = (await read_waiting()).filter(({ refused }) => refused === undefined);
      const batch = next_batch(waiting, limit);
      if (!batch.length) return;
      try {
        await call("POST", "changes", { changes: batch.map(({ change }) => change) });
      } catch (error) {
        if (!has_status(error, 400, 413, 422)) throw error;
        if (batch.length > 1) {
          limit = Math.ceil(batch.length / 2);
        } else {
          await refuse_waiting(batch[0], error.message.replace(/^changes\[0]\.?/, ""));
          limit = MAX_CHANGES;
        }
        continue;
      }
      await forget_waiting(batch);
    }
  }

  private async receive(): Promise<void> {
    for (let more = true; more; ) {
      const page = await call<ChangesPage>("GET", `changes?since=${await read_seq()}`);
      if (page.ideas.length) await store_answer(page.ideas, page.seq);
      more = page.more;
    }
  }
}

export const sync = new Sync(ideas);
