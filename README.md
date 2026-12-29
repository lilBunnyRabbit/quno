# quno

Write ideas down before they are gone. A phone app (PWA) that saves ideas on the device first, works offline, and syncs with your own server after you log in. Every idea has a state (new, in progress, done or dropped), and you choose which projects agents may read. Agents connect over MCP or a plain API, read the ideas and set their state.

Live: https://quno.lilbunnyrabbit.workers.dev

```sh
bun install
bun dev
bun run check && bun run test && bun run build
```

The app is built to `dist` and served by a Cloudflare Worker (`worker/`), which also answers `/api/` from a D1 database. To run both locally, without a Cloudflare account:

```sh
cp .dev.vars.example .dev.vars   # the token to log in with
bun run db:migrate:local
bun run build && bunx wrangler dev
```

Log in with the token from `.dev.vars`: "Log in to sync" at the top of the write screen. For work on the screens, run `bun dev` next to `wrangler dev`: it passes `/api/`, `/agent/`, `/mcp` and the login for ChatGPT on to the Worker. A client that is not a browser must send the `Origin` header itself:

```sh
url=http://localhost:8787
curl -c jar -H "Origin: $url" -d '{"token":"fake-token-for-local-use-only"}' $url/api/login
curl -b jar -H "Origin: $url" -d '{"changes":[{"change_id":"1","id":"a","text":"First idea"}]}' $url/api/changes
curl -b jar "$url/api/changes?since=0"
```

## Agents

Agents connect in one of two ways, each with its own token: over MCP at `/mcp`, or with the plain API under `/agent/`. Both do the same. Agents can list and read the ideas you do not hide, and set their state with a note. They cannot add, edit, move or delete ideas. The agent's name is shown on the ideas whose state it set.

```sh
bun run agent add claude      # 1 to 32 letters, digits, - or _
bun run agent list
bun run agent remove claude   # its token stops working at once
```

These work on the local database, `--remote` works on the real one. `add` writes two files to `.agent-tokens/`, which git ignores, and prints their paths: a `.json` file for Claude Code, and a `.txt` file with only the token, for pasting into the settings of another client. `remove` deletes both. To connect Claude Code:

```sh
cat "<the printed .json file>" | claude mcp add-json --scope user quno-local -
```

Run it outside of a Claude Code session. Claude Code keeps its own copy of the token, so you can delete the files afterwards. Check the connection with `/mcp` in a new session. To disconnect after removing the agent: `claude mcp remove --scope user quno-local`. With `--remote` the server is called `quno`.

### Plain API

For clients that cannot use MCP, such as the adapter of a private ChatGPT plugin. [`openapi.yaml`](./openapi.yaml) describes it in full, and a test compares that file with the code.

```sh
url=http://localhost:8787
auth="Authorization: Bearer $(cat .agent-tokens/local/claude.txt)"
curl -H "$auth" $url/agent/projects
curl -H "$auth" "$url/agent/ideas?project=webos&state=new&search=window"   # an empty project= means the ideas without one
curl -H "$auth" $url/agent/ideas/a
curl -H "$auth" -d '{"state":"done","revision":1,"note":"Finished"}' $url/agent/ideas/a/state
```

### ChatGPT

There are two ways. A private plugin, made with Plugin Creator from `openapi.yaml` and hosted on ChatGPT Sites, calls the plain API with a fixed token from the site's settings. Where ChatGPT offers custom MCP servers, it can connect to `/mcp` itself, as follows.

ChatGPT connects to `/mcp` with a login instead of a fixed token, and only to the live address. If you have used quno in this browser before, open it first and let it update to the version with this login. An older copy would show the app in place of the page below. In ChatGPT, turn on developer mode, add a connector with the address `https://quno.lilbunnyrabbit.workers.dev/mcp` and choose OAuth. It opens a page of quno that says what ChatGPT may do. Type the token you log in with, then choose Allow. ChatGPT does not get that token.

ChatGPT can do the same as other agents, and is called `chatgpt` in the list and on the ideas. There is one connection: allowing again ends the earlier one. It also ends after 90 days without use. To disconnect, which works at once:

```sh
bun run agent remove chatgpt --remote
```

Then remove the connector in ChatGPT too. An agent named `chatgpt` that you added with a fixed token is never replaced, so remove it before you connect ChatGPT. "Log out all devices" in the app does not disconnect agents.

## Deploy

From the PC, after `bunx wrangler login`. Migrations go first, because the new code can need them:

```sh
bunx wrangler d1 migrations apply DB --remote
bun run build && bunx wrangler deploy
```

The logins of ChatGPT are in a KV store. Before the first deploy that needs it, create it once, add the printed `id` to `OAUTH_KV` in `wrangler.jsonc`, and commit that:

```sh
bunx wrangler kv namespace create quno-oauth
```

The login token is the secret `OWNER_TOKEN`; `bunx wrangler secret put OWNER_TOKEN` replaces it.

The branch `pwa` is the version without a server at https://lilbunnyrabbit.github.io/quno/, deployed on push. The older Go CLI lives on `cli`.
