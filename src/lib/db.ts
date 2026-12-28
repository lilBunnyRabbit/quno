import type { Change, Fields, Idea, ServerIdea } from "./api";

export type { Idea } from "./api";

export const is_sent = (idea: Idea): boolean => idea.state !== "new";

/** A change that the server has not confirmed yet. */
export interface Waiting {
  /** Grows with every change, so the keys give the order to send in. */
  key: number;
  change: Change;
  /** Why the server refused it. It is then kept, but not sent again on its own. */
  refused?: string;
}

/** What to do with a stored idea: the idea to keep (null deletes it) and the fields the server has to hear about. */
interface Step {
  idea: Idea | null;
  fields: Fields;
}

export interface Written {
  id: string;
  before?: Idea;
  after: Idea | null;
}

export const DB_NAME = "quno";
type Store = "ideas" | "changes" | "meta";
const STORES: Store[] = ["ideas", "changes", "meta"];
const SEQ = "seq";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      // Only a development copy can still have the ideas of 0.2.0.
      if (!db.objectStoreNames.contains("ideas")) db.createObjectStore("ideas", { keyPath: "id" });
      db.createObjectStore("changes", { keyPath: "key", autoIncrement: true }).createIndex("idea", "change.id");
      db.createObjectStore("meta");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Opens per call: phones drop idle connections in the background, and a dead one would fail the next save. */
async function run<T>(
  mode: IDBTransactionMode,
  action: (store: (name: Store) => IDBObjectStore) => { readonly result: T },
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORES, mode, { durability: "strict" });
      const request = action((name) => transaction.objectStore(name));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

const NO_RESULT = { result: undefined };

export const read_ideas = (): Promise<Idea[]> => run("readonly", (store) => store("ideas").getAll());
export const read_waiting = (): Promise<Waiting[]> => run("readonly", (store) => store("changes").getAll());
export const read_seq = async (): Promise<number> =>
  (await run<number | undefined>("readonly", (store) => store("meta").get(SEQ))) ?? 0;

const overlap = (a: Fields, b: Fields): boolean =>
  (["text", "project", "state", "deleted"] as const).some((name) => a[name] !== undefined && b[name] !== undefined);

/** Adds a change to send. When it sets again what the server refused before, the two become one new try. */
function enqueue(changes: IDBObjectStore, id: string, fields: Fields): void {
  const request = changes.index("idea").getAll(id) as IDBRequest<Waiting[]>;
  request.onsuccess = () => {
    let next = fields;
    for (const { key, change, refused } of request.result) {
      if (refused === undefined || !overlap(change, fields)) continue;
      next = { ...change, ...next };
      changes.delete(key);
    }
    changes.add({ change: { ...next, id, change_id: crypto.randomUUID() } });
  };
}

/**
 * Changes what is stored now, not a copy read earlier, so marking an idea never brings back a text that was edited since.
 * The ideas and the changes to send are written together, all or none. Returns the ideas as they were and as they are now;
 * `change` skips one by returning nothing.
 */
export const change_ideas = (
  ids: readonly string[],
  change: (stored: Idea | undefined, id: string) => Step | undefined,
): Promise<Written[]> =>
  run("readwrite", (store) => {
    const result: Written[] = [];
    for (const id of ids) {
      const request = store("ideas").get(id) as IDBRequest<Idea | undefined>;
      request.onsuccess = () => {
        const step = change(request.result, id);
        if (!step) return;
        if (step.idea) store("ideas").put(step.idea);
        else store("ideas").delete(id);
        enqueue(store("changes"), id, step.fields);
        result.push({ id, before: request.result, after: step.idea });
      };
    }
    return { result };
  });

/** The server has these changes now. */
export const forget_waiting = (sent: readonly Waiting[]): Promise<undefined> =>
  run("readwrite", (store) => {
    for (const { key } of sent) store("changes").delete(key);
    return NO_RESULT;
  });

/**
 * Keeps a change that the server refused. A later change of the same fields takes it over and gets its own try,
 * otherwise it stays with the reason.
 */
export const refuse_waiting = ({ key, change }: Waiting, reason: string): Promise<undefined> =>
  run("readwrite", (store) => {
    const changes = store("changes");
    const request = changes.index("idea").getAll(change.id) as IDBRequest<Waiting[]>;
    request.onsuccess = () => {
      const earlier = request.result.filter((other) => other.key < key && other.refused !== undefined);
      const all = { ...Object.assign({}, ...earlier.map((other) => other.change)), ...change } as Change;
      const later = request.result.find((other) => other.key > key && overlap(other.change, all));
      for (const other of earlier) changes.delete(other.key);
      if (later) {
        changes.delete(key);
        changes.put({ ...later, change: { ...all, ...later.change } });
      } else {
        // The first reason is the real one: without the refused change, a later one can fail only because of it.
        changes.put({ key, change: all, refused: earlier[0]?.refused ?? reason });
      }
    };
    return NO_RESULT;
  });

export const retry_refused = (): Promise<undefined> =>
  run("readwrite", (store) => {
    const request = store("changes").getAll() as IDBRequest<Waiting[]>;
    request.onsuccess = () => {
      for (const { key, change, refused } of request.result) {
        if (refused !== undefined) store("changes").put({ key, change });
      }
    };
    return NO_RESULT;
  });

/** Stores what the server sent together with its `seq`. Fields that still wait to be sent stay as they are here. */
export const store_answer = (rows: readonly ServerIdea[], seq: number): Promise<undefined> =>
  run("readwrite", (store) => {
    const ideas = store("ideas");
    for (const { deleted_at, seq: _, ...row } of rows) {
      const stored = ideas.get(row.id) as IDBRequest<Idea | undefined>;
      const waiting = store("changes").index("idea").getAll(row.id) as IDBRequest<Waiting[]>;
      waiting.onsuccess = () => {
        const own = Object.assign({}, ...waiting.result.map(({ change }) => change)) as Partial<Change>;
        const { change_id: __, deleted = deleted_at !== null, ...fields } = own;
        if (deleted) {
          ideas.delete(row.id);
          return;
        }
        const state_from = fields.state && stored.result ? stored.result : row;
        ideas.put({ ...row, ...fields, state_by: state_from.state_by, state_at: state_from.state_at });
      };
    }
    store("meta").put(seq, SEQ);
    return NO_RESULT;
  });
