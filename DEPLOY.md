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
| Checkout | a stable checkout, e.g. `/Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy` (detached git worktree of `origin/main`) | never the dev worktree |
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

The public-demo branch must be merged into `origin/main` first: older
revisions lack `server/src/public-demo.mjs` and `install.sh` refuses them.
Local `main` is checked out in another worktree and may be stale, so the
deploy checkout is a **detached** worktree of `origin/main`.

```sh
# one-time: a stable, detached checkout of origin/main
git -C /Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-city-slice fetch origin
git -C /Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-city-slice worktree add --detach \
  /Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy origin/main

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
   If a check fails both agents are stopped and their plists removed, so a
   broken deploy does not start again at the next login;
7. with `--funnel` runs `tailscale funnel --bg --https=10000 http://127.0.0.1:28811`,
   otherwise prints that command.

### Update

```sh
git -C /Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy fetch origin
git -C /Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy checkout --detach origin/main
/Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy/scripts/deploy/install.sh \
  /Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy
```

The same script rebuilds, migrates, reseeds (keeping visitor accounts) and
restarts the agents. Funnel stays as it was.

## Go/no-go: client addresses through the real Funnel

Every per-client limit depends on tailscaled writing the visitor's address
into `X-Forwarded-For`. This cannot be tested without Funnel, so check it
right after `--funnel`, **before announcing the URL**, from a device that is
not on the tailnet (e.g. a phone on cellular):

1. **Attribution.** `curl -s -X POST -H 'content-type: application/json' -d '{"email":"probe1@example.com"}' https://dans-mac-studio.tailc56ca0.ts.net:10000/api/auth/signup`
   must answer with a `devCode`. A `503` with `client_unattributed` means
   tailscaled sent no address: sign-in is closed for everyone (fail closed,
   by design). **No-go**: run `rollback.sh`.
2. **No spoofing.** Repeat with `-H 'X-Forwarded-For: 198.51.100.1'` and a
   new email six times, changing the forged address each time. The signup
   budget is 5 per address, so one of them (counting step 1) must be `429`.
   If all six succeed, tailscaled passes the client's header
   through instead of appending its own entry, so the limits can be dodged.
   **No-go**: run `rollback.sh`.
3. `tail ~/Library/Logs/nervix-world-demo/api.err.log` shows no
   `unhandled rejection` lines.

Delete the probe accounts afterwards if you like (`psql -h /tmp -d nervix_world_demo -c "DELETE FROM users WHERE email LIKE 'probe%@example.com'"`).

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
  code cannot be brute-forced from many addresses. Only valid emails of at
  most 254 characters become per-email keys; full limiter tables evict their
  least recently used key. The merchant assistant is limited per client as
  well. Anyone can still spend a known email's verify budget (griefing, not
  takeover): that is the price of the brute-force bound.
- **Fail closed.** A sign-in request the proxy cannot attribute to a client
  (loopback with no `X-Forwarded-For`) is refused with `503
  client_unattributed` rather than sharing one budget among all visitors.
- **Presence bounds.** At most 8 open sockets per client address, and a
  socket that has not joined within 10 s is closed, on top of the global cap.
- **Robust requests.** A malformed request URL (for example `/api//`) is a
  4xx, never a crash; the proxy collapses leading slashes, and a stray
  rejected promise is logged instead of exiting.
- **Public account ids** are random (`usr_pub_` + 16 hex), not derived from
  the email.
- **Client address.** The API counts a request under its socket address; only
  when the socket is loopback does it use the right-most `X-Forwarded-For`
  entry. `serve.mjs` replaces `X-Forwarded-For` with exactly one address (the
  right-most entry written by tailscaled), so a client cannot spoof its key.
- **Separate database** `nervix_world_demo`; the session cookie is `Secure`.
  Browsers do not separate cookies by port, so every service on
  `dans-mac-studio.tailc56ca0.ts.net` (any Funnel or Serve port) can read and
  overwrite `nervix_session`; a `__Host-` prefix would not change that. Do not
  publish other apps on this host name while the demo is up.
- **Web headers.** CSP (`script-src 'self' 'wasm-unsafe-eval'`, blob:/data:
  for GLB textures, same-origin `wss:` for presence, `frame-ancestors 'none'`),
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `X-Frame-Options: DENY`. No HSTS on purpose: it would apply to every port of
  the tailnet host name. Request bodies over 256 KiB are refused at the proxy;
  requests must arrive within 30 s (headers 15 s), and an aborted upload ends
  the upstream request. Static files carry `ETag`/`Last-Modified`, so the
  GLBs revalidate with `304` instead of downloading again.

Fixture walkers do not walk in the demo (they need fixture sessions, which are
refused); their characters and avatars are seeded.

## Troubleshooting

| Symptom | Check |
|---|---|
| `install: error: port 2881x is used by another process` | `lsof -nP -iTCP:28810 -sTCP:LISTEN`; the script never stops a process it does not own |
| API agent keeps restarting | `tail ~/Library/Logs/nervix-world-demo/api.err.log`; a line `public demo refused to start: ...` names the unsafe setting |
| `migration NNN_... : ERROR: ... already exists` | an earlier install was killed after that migration committed but before its ledger row; record it: `psql -h /tmp -d nervix_world_demo -c "INSERT INTO nervix_deploy_migrations (filename) VALUES ('NNN_....sql')"`, then install again |
| `has a schema but no deploy ledger` | the database was created by hand; `rollback.sh --drop-db`, then install again |
| Page loads, no other players / presence fails | `PRESENCE_ALLOWED_ORIGINS` must equal the public origin; check `web.err.log` and that Funnel forwards WebSockets |
| Sign-in answers `503 client_unattributed` | tailscaled is not sending `X-Forwarded-For`; see Go/no-go above |
| Agent status | `launchctl print gui/$(id -u)/com.nervix.world.demo-api` |
| Funnel status | `tailscale funnel status` |
| Local health | `curl -s http://127.0.0.1:28811/api/health` and `curl -s -H 'Cookie: nervix_session=sess_fixture_admin' http://127.0.0.1:28811/api/me` (must say `signed_out`) |
