# quno

Write ideas down before they are gone. A phone app (PWA) that saves ideas on the device first, works offline, and syncs with your own server after you log in. Every idea has a state (new, in progress, done or dropped), and you choose which projects agents will be allowed to read.

Live: https://lilbunnyrabbit.github.io/quno/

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

Log in with the token from `.dev.vars`: "Log in to sync" at the top of the write screen. For work on the screens, run `bun dev` next to `wrangler dev`: it passes `/api/` on to the Worker. A client that is not a browser must send the `Origin` header itself:

```sh
url=http://localhost:8787
curl -c jar -H "Origin: $url" -d '{"token":"fake-token-for-local-use-only"}' $url/api/login
curl -b jar -H "Origin: $url" -d '{"changes":[{"change_id":"1","id":"a","text":"First idea"}]}' $url/api/changes
curl -b jar "$url/api/changes?since=0"
```

Pushing the `pwa` branch deploys to GitHub Pages. The older Go CLI lives on `master`.
