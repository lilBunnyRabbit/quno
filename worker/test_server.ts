import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createTestHarness } from "wrangler";

export const ORIGIN = "https://quno.test";
export const TOKEN = "test-token";
const ROOT = fileURLToPath(new URL("..", import.meta.url));

export const workers = (OWNER_TOKEN: string) => [
  { configPath: "wrangler.jsonc", secrets: { OWNER_TOKEN } },
];

// Wrangler does not start without the folder of the built app, and tests run before the build.
mkdirSync(`${ROOT}dist`, { recursive: true });

export const server = createTestHarness({ root: ROOT, workers: workers(TOKEN) });

/** Starts the Worker when needed, with an empty database. */
export async function reset(): Promise<void> {
  await server.listen();
  await server.reset();
  await server.getWorker().applyD1Migrations("DB");
}

/** What a later step does for agents: the state and note change on the server, not on the phone. */
export async function agent_sets(id: string, state: string, note: string): Promise<void> {
  const { DB } = await server.getWorker().getEnv();
  await DB.prepare(
    `UPDATE ideas SET state = ?, note = ?, state_by = 'agent', state_at = 5, revision = revision + 1,
      seq = (SELECT max(seq) + 1 FROM ideas) WHERE id = ?`,
  )
    .bind(state, note, id)
    .run();
}
