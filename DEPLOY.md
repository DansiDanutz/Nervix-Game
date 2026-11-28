# Deploying the Nervix World public demo

The public demo runs on the Mac Studio and is published through Tailscale
Funnel. It is a **demo**: no payments, no paid providers, no fixture
identities, its own database.

Public URL: **https://dans-mac-studio.tailc56ca0.ts.net:10000**

## What runs where

```
internet ──HTTPS──> Tailscale Funnel :10000 (tailscaled, TLS)
                         │  http, X-Forwarded-For = client address
                         ▼
          com.nervix.world.demo-web   127.0.0.1:28811   scripts/deploy/serve.mjs
            ├─ /            app/dist (static client, SPA fallback)
            ├─ /api/*   ──> API, /api prefix stripped
            └─ /presence ─> API WebSocket (raw upgrade proxy)
                         ▼
          com.nervix.world.demo-api   127.0.0.1:28810   server/src/index.mjs
                         ▼
          Postgres (socket /tmp)      database nervix_world_demo
```

| Piece | Where | Notes |
|---|---|---|
| Web server | launchd user agent `com.nervix.world.demo-web`, `127.0.0.1:28811` | `scripts/deploy/serve.mjs`, no dependencies |
| API | launchd user agent `com.nervix.world.demo-api`, `127.0.0.1:28810` | `server/src/index.mjs` in public demo mode |
| Database | `postgres:///nervix_world_demo?host=%2Ftmp` | separate from every dev/test database |
| Funnel | `tailscale funnel --https=10000` → `http://127.0.0.1:28811` | other Funnel/Serve routes are separate |
| Checkout | a stable checkout, e.g. `/Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy` (git worktree of `main`) | never the dev worktree |
| Logs | `~/Library/Logs/nervix-world-demo/{api,api.err,web,web.err}.log` | |

Both services bind 127.0.0.1 only; Funnel is the only public entry. Ports
8787, 18787, 8799 and 8796 belong to other services and are never used.

### Service environment (set in the plists, nothing secret)

API: `NODE_ENV=production`, `NERVIX_WORLD_PUBLIC_DEMO=1`, `PORT=28810`,
`DATABASE_URL=postgres:///nervix_world_demo?host=%2Ftmp`,
`PRESENCE_ALLOWED_ORIGINS=https://dans-mac-studio.tailc56ca0.ts.net:10000`,
`USER`, `HOME` (libpq needs the user name).

Web: `SERVE_PORT=28811`, `API_URL=http://127.0.0.1:28810`,
`DIST_DIR=<checkout>/app/dist`, `PUBLIC_ORIGIN=https://dans-mac-studio.tailc56ca0.ts.net:10000`.

The client is built with `VITE_WS_URL` unset, so it connects to
same-origin `wss://<host>:10000/presence` (`app/src/net/presenceCore.ts`).

## Deploy

```sh
# one-time: a stable checkout of main
git -C /Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-city-slice worktree add \
  /Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy main

# deploy (idempotent); --funnel also publishes port 10000
/Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy/scripts/deploy/install.sh \
  /Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy --funnel
```

`install.sh <checkout> [--funnel]`:

1. checks the checkout, tools, node 20+ (it resolves `command -v node` to the
   real binary), 2 GiB free disk and Postgres;
2. installs dependencies and builds the client (`pnpm exec vite build`,
   `VITE_WS_URL` unset);
3. creates `nervix_world_demo` if absent and applies new migrations, recorded
   in the `nervix_deploy_migrations` table of that database;
4. runs the public demo seed (`server/seed/public-demo.mjs`) in a clean
   environment;
5. renders the two plists from `scripts/deploy/launchd/*.plist.template`
   (absolute node path, checkout, logs), lints them, stops the old agents,
   refuses if another process holds 28810/28811, and bootstraps the agents;
6. health-checks: API and proxy up, client served, a fixture session cookie is
   signed out, `POST /api/orders` is 403, the house directory is populated.
   If a check fails both agents are stopped again;
7. with `--funnel` runs `tailscale funnel --bg --https=10000 http://127.0.0.1:28811`,
   otherwise prints that command.

### Update

```sh
git -C /Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy pull --ff-only
/Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy/scripts/deploy/install.sh \
  /Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy
```

The same script rebuilds, migrates, reseeds (keeping visitor accounts) and
restarts the agents. Funnel stays as it was.

## Rollback (one command)

```sh
/Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy/scripts/deploy/rollback.sh
```

Turns off Funnel on port 10000 only (`tailscale funnel --https=10000 off`;
other routes are untouched), boots out both agents and removes their plists.
Add `--drop-db` to also drop `nervix_world_demo`. Logs are kept.

## Demo-mode guarantees

`NERVIX_WORLD_PUBLIC_DEMO=1` (see `server/src/public-demo.mjs`):

- **Boot guard.** The API exits non-zero with a clear message if
  `NODE_ENV=test`, if payments would be live (`NERVIXPAY_MODE=live`), if any of
  `NERVIX_WORLD_TEST_SUBSCRIBER`, `NERVIXPAY_AGENT_TOKEN`,
  `NERVIXPAY_WEBHOOK_SECRET`, `AGENT_MODEL_KEY`, `SPEECH_KEY`, `RESEND_API_KEY`
  is set, or if `DATABASE_URL` is missing or names a database without `demo`.
- **No payments.** Live payments cannot be built, and every order, payment,
  webhook, agent-checkout-confirm and campaign write route answers
  `403 demo_disabled` (`server/src/routes/public-demo-policy.mjs`), including
  the simulated demo payment events.
- **No paid keys.** The model provider, speech, email and payment adapter are
  built from an empty environment: the merchant assistant answers with the
  offline `localProvider` from approved knowledge and the catalogue, and speech
  is captions only (no synthesized voice of any kind).
- **No fixture sessions.** The seed creates no session and deletes every
  `sess_fixture*` row; the session resolver also refuses any `sess_fixture*` id
  for HTTP and presence, so the ids published in this repository are dead.
  The fixture admin is not seeded and any admin role is demoted to player.
- **Seeded accounts cannot be taken over.** A public-demo account is one whose
  id starts with `usr_pub_`. Only public signup creates such ids (derived on
  the server from the email hash, always role `player`). Login codes, the
  on-screen `devCode` and sessions are issued **only** to `usr_pub_` accounts
  with role player, so seeded, fixture, merchant and admin accounts get nothing.
  Signup refuses an email that already exists (`email_taken`) and any reserved
  `.invalid` address (all fixture emails). There is no email provider, so the
  `devCode` is shown on screen; a demo account is only as private as its email
  address is secret, and it is a free explorer account that owns nothing.
- **`POST /session`** writes nothing and ignores any client-chosen `userId`:
  it returns the cookie's user or a throwaway `guest_*` id.
- **Rate limits** (per client): signup 5 then 1/min, login 5 then 1/min,
  verify 10 then 2/min, and verify per email 5 then 1 per 2 min, so a 6-digit
  code cannot be brute-forced from many addresses. The merchant assistant is
  limited per client as well.
- **Client address.** The API counts a request under its socket address; only
  when the socket is loopback does it use the right-most `X-Forwarded-For`
  entry. `serve.mjs` replaces `X-Forwarded-For` with exactly one address (the
  right-most entry written by tailscaled), so a client cannot spoof its key.
- **Separate database** `nervix_world_demo`; the session cookie is `Secure`.
- **Web headers.** CSP (`script-src 'self' 'wasm-unsafe-eval'`, blob:/data:
  for GLB textures, same-origin `wss:` for presence, `frame-ancestors 'none'`),
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `X-Frame-Options: DENY`. No HSTS on purpose: it would apply to every port of
  the tailnet host name. Request bodies over 256 KiB are refused at the proxy.

Fixture walkers do not walk in the demo (they need fixture sessions, which are
refused); their characters and avatars are seeded.

## Troubleshooting

| Symptom | Check |
|---|---|
| `install: error: port 2881x is used by another process` | `lsof -nP -iTCP:28810 -sTCP:LISTEN`; the script never stops a process it does not own |
| API agent keeps restarting | `tail ~/Library/Logs/nervix-world-demo/api.err.log`; a line `public demo refused to start: ...` names the unsafe setting |
| `has a schema but no deploy ledger` | the database was created by hand; `rollback.sh --drop-db`, then install again |
| Page loads, no other players / presence fails | `PRESENCE_ALLOWED_ORIGINS` must equal the public origin; check `web.err.log` and that Funnel forwards WebSockets |
| Everyone shares one rate limit (429 for a first-time visitor) | tailscaled is not sending `X-Forwarded-For`, so every Funnel visitor counts as 127.0.0.1. Test: 6 signups from one network, then 1 from another (e.g. phone on cellular) must still succeed |
| Agent status | `launchctl print gui/$(id -u)/com.nervix.world.demo-api` |
| Funnel status | `tailscale funnel status` |
| Local health | `curl -s http://127.0.0.1:28811/api/health` and `curl -s -H 'Cookie: nervix_session=sess_fixture_admin' http://127.0.0.1:28811/api/me` (must say `signed_out`) |
