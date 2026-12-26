export interface Idea {
  id: string;
  text: string;
  /** Empty when the idea has no project. */
  project: string;
  created: number;
  /** Last time the idea was added, edited or moved. */
  updated: number;
  /** When the idea was marked as sent to the agents. Ideas saved before 0.2.0 have no such field and count as new. */
  sent?: number;
}

export const is_sent = (idea: Idea): boolean => idea.sent !== undefined;

/** Every lilbunnyrabbit.github.io page shares one origin, so the name must stay unique to this app. */
export const DB_NAME = "quno";
const STORE = "ideas";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Opens per call: phones drop idle connections in the background, and a dead one would fail the next save. */
async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => { readonly result: T }): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode, { durability: "strict" });
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const read_ideas = (): Promise<Idea[]> => run("readonly", (store) => store.getAll());
export const put_idea = (idea: Idea): Promise<IDBValidKey> => run("readwrite", (store) => store.put(idea));

/**
 * Changes what is stored now, not a copy read earlier, so marking an idea never brings back a text that was edited since.
 * All or none are written. Returns the written ideas; `change` skips one by returning nothing.
 */
export const change_ideas = (ids: readonly string[], change: (stored: Idea | undefined, id: string) => Idea | undefined): Promise<Idea[]> =>
  run("readwrite", (store) => {
    const result: Idea[] = [];
    for (const id of ids) {
      const request = store.get(id) as IDBRequest<Idea | undefined>;
      request.onsuccess = () => {
        const idea = change(request.result, id);
        if (!idea) return;
        store.put(idea);
        result.push(idea);
      };
    }
    return { result };
  });

export const delete_idea = (id: string): Promise<undefined> => run("readwrite", (store) => store.delete(id));
