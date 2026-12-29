import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const USAGE = `Usage:
  bun run agent add <name> [--remote]
  bun run agent list [--remote]
  bun run agent remove <name> [--remote]

Works on the local database. --remote works on the real one.`;

type Row = Record<string, unknown>;

export interface Target {
  url: string;
  /** The name of the server in Claude Code. */
  server: string;
  folder: string;
  run_sql: (sql: string) => Row[] | Promise<Row[]>;
}

/** The configuration for Claude Code, and the token alone for pasting. */
const token_files = (folder: string, name: string): string[] => [join(folder, `${name}.json`), join(folder, `${name}.txt`)];

/** The returned text gets printed, so it must never contain a token. */
export async function manage_agents(args: string[], { url, server, folder, run_sql }: Target): Promise<string> {
  const [command, name = "", ...rest] = args;
  if (rest.length || !["add", "list", "remove"].includes(command) || (command === "list" && name)) throw new Error(USAGE);

  if (command === "list") {
    const rows = await run_sql("SELECT name FROM agents ORDER BY name");
    return rows.length ? rows.map((row) => row.name).join("\n") : "There are no agents.";
  }

  // The name goes into the SQL and into a file name.
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(name)) {
    throw new Error("A name has 1 to 32 letters (a to z), digits, - or _, and starts with a letter or digit.");
  }

  if (command === "remove") {
    const [removed] = await run_sql(`DELETE FROM agents WHERE name = '${name}' RETURNING name, token_hash`);
    if (!removed) throw new Error(`There is no agent named ${name}.`);
    for (const file of token_files(folder, String(removed.name))) rmSync(file, { force: true });
    // Connected by a login: the row holds a marker instead of a token's hash.
    if (String(removed.token_hash).startsWith("oauth:")) return `Removed ${removed.name}. It has no access any more. Remove quno in its own settings too.`;
    return `Removed ${removed.name}. Its token no longer works. To disconnect Claude Code: claude mcp remove --scope user ${server}`;
  }

  if (name.toLowerCase() === "owner") throw new Error("The name owner stands for you. Choose another one.");
  const token = randomBytes(32).toString("hex");
  const token_hash = createHash("sha256").update(token).digest("hex");
  const [config_file, token_file] = token_files(folder, name);
  const contents = [
    [config_file, JSON.stringify({ type: "http", url, headers: { Authorization: `Bearer ${token}` } })],
    [token_file, token],
  ];
  // The files of an agent that has the name already must stay as they are.
  const new_file = (file: string): string => `${file}.new`;
  mkdirSync(folder, { recursive: true });
  try {
    for (const [file, content] of contents) writeFileSync(new_file(file), content, { mode: 0o600 });
    const [added] = await run_sql(
      `INSERT INTO agents (name, token_hash) VALUES ('${name}', '${token_hash}') ON CONFLICT DO NOTHING RETURNING name`,
    );
    if (!added) throw new Error(`There is already an agent named ${name}.`);
    for (const [file] of contents) renameSync(new_file(file), file);
  } finally {
    for (const [file] of contents) rmSync(new_file(file), { force: true });
  }
  return `Added ${name}. Its token is in these files, which git ignores:
  ${config_file}
  ${token_file}

To connect Claude Code, run this outside of a Claude Code session, in PowerShell or a Unix shell:
  cat "${config_file}" | claude mcp add-json --scope user ${server} -

The second file has only the token, for pasting into the settings of a ChatGPT plugin. Never paste it into a chat.

Both keep their own copy of the token, so you can delete the files after that.`;
}

function run_wrangler(sql: string, place: "--local" | "--remote"): Row[] {
  const wrangler = join(ROOT, "node_modules/wrangler/bin/wrangler.js");
  const { status, stdout, stderr } = spawnSync("node", [wrangler, "d1", "execute", "DB", place, "--yes", "--json", "--command", sql], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (status !== 0) throw new Error(`The database did not accept the command.\n${stdout}${stderr}`);
  return JSON.parse(stdout)[0].results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const remote = args.includes("--remote");
  const place = remote ? "--remote" : "--local";
  try {
    const text = await manage_agents(
      args.filter((arg) => arg !== "--remote"),
      {
        url: remote ? "https://quno.lilbunnyrabbit.workers.dev/mcp" : "http://localhost:8787/mcp",
        server: remote ? "quno" : "quno-local",
        folder: join(ROOT, ".agent-tokens", place.slice(2)),
        run_sql: (sql) => run_wrangler(sql, place),
      },
    );
    console.log(text);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
