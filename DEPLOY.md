# Deploying the Nervix World public demo

The public demo runs on the host machine and is published through Tailscale
Funnel. It is a **demo**: no payments, no paid providers, no fixture
identities, its own database.

Public URL: **https://<public-host>:10000**

Placeholders: `<public-host>` is the machine's Funnel hostname
(`<machine>.<tailnet>.ts.net`), `<repo>` is a checkout of this repository that
tracks `origin`, and `<deploy-checkout>` is the stable deploy worktree (for
example a sibling directory `nervix-world-demo-deploy`).

No hostname is kept in this public repository. `install.sh` and
`isolated/install-isolated.sh` get the Funnel origin from
`scripts/deploy/public-origin.mjs`, which asks the machine's own Tailscale
(`tailscale status --json`, `Self.DNSName`) and adds the Funnel port. Set
`NERVIX_PUBLIC_ORIGIN=https://<host>:<port>` to override it (through sudo for the
isolated install: `sudo NERVIX_PUBLIC_ORIGIN=... install-isolated.sh ...`).
`node scripts/deploy/public-origin.mjs 10000` prints what an install would use.

The architecture and threat model are in
[`docs/architecture/world-platform.md`](docs/architecture/world-platform.md);
contributor rules are in [`AGENTS.md`](AGENTS.md). The one rule for both: the
client is open source and untrusted, and the server enforces every rule.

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
| Checkout | `<deploy-checkout>`, a detached git worktree of `origin/main` | never the dev worktree |
| Logs | `~/Library/Logs/nervix-world-demo/{api,api.err,web,web.err}.log` | |

Both services bind 127.0.0.1 only; Funnel is the only public entry. Ports
8787, 18787, 8799 and 8796 belong to other services and are never used.

### Service environment (set in the plists, nothing secret)

API: `NODE_ENV=production`, `NERVIX_WORLD_PUBLIC_DEMO=1`, `PORT=28810`,
`DATABASE_URL=postgres:///nervix_world_demo?host=%2Ftmp`,
`PRESENCE_ALLOWED_ORIGINS=https://<public-host>:10000`,
`USER`, `HOME` (libpq needs the user name).

Web: `SERVE_PORT=28811`, `API_URL=http://127.0.0.1:28810`,
`DIST_DIR=<checkout>/app/dist`, `PUBLIC_ORIGIN=https://<public-host>:10000`.

`HOST` is not used in public demo mode: the API always binds `127.0.0.1`
(`PUBLIC_DEMO_HOST`), and Funnel plus `serve.mjs` are the only way in.

The client is built with `VITE_WS_URL` unset, so it connects to
same-origin `wss://<host>:10000/presence` (`app/src/net/presenceCore.ts`).

## Deploy

The public-demo branch must be merged into `origin/main` first: older
revisions lack `server/src/public-demo.mjs` and `install.sh` refuses them.
Local `main` is checked out in another worktree and may be stale, so the
deploy checkout is a **detached** worktree of `origin/main`.

```sh
# one-time: a stable, detached checkout of origin/main
git -C <repo> fetch origin
git -C <repo> worktree add --detach \
  <deploy-checkout> origin/main

# deploy (idempotent); --funnel also publishes port 10000
<deploy-checkout>/scripts/deploy/install.sh \
  <deploy-checkout> --funnel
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
git -C <deploy-checkout> fetch origin
git -C <deploy-checkout> checkout --detach origin/main
<deploy-checkout>/scripts/deploy/install.sh \
  <deploy-checkout>
```

The same script rebuilds, migrates, reseeds (keeping visitor accounts) and
restarts the agents. Funnel stays as it was.

## Front end on Vercel

The public domain serves the client from the Vercel project `nervix-world`,
which has no Git integration: every deploy is a manual upload of the client
that `install.sh` just built. `install.sh` does **not** update Vercel, so after
an update the old client stays live until you do this.

`app/vercel.json` proxies `/api/:path*` to a placeholder origin
(`https://nervix-api-origin.invalid`), so this public repository never names
the Funnel host. `scripts/deploy/vercel-config.mjs` renders the real file:
it puts in the origin from `NERVIX_API_ORIGIN` and drops `framework` and
`outputDirectory`, because the upload is the built `dist` itself. An upload
of the unrendered file fails closed: `.invalid` never resolves.

```sh
stage=$(mktemp -d)
rsync -a --exclude '*.br' --exclude '*.gz' <deploy-checkout>/app/dist/ "$stage/"
NERVIX_API_ORIGIN=https://<funnel-host>:10000 \
  node <deploy-checkout>/scripts/deploy/vercel-config.mjs "$stage"
cd "$stage"
vercel link --yes --project nervix-world --scope <vercel-team>
rm -f .env.local   # link pulls project env; Vercel skips .env* on upload, but keep none
vercel deploy --prod --yes --scope <vercel-team>
```

Check it: `https://<public-host>/` must reference the same
`assets/index-*.js` as `<deploy-checkout>/app/dist/index.html`, and
`curl https://<public-host>/api/casino/entry` must answer JSON. To undo,
promote the previous deployment: `vercel promote <previous-url> --scope <vercel-team>`.

## Go/no-go: client addresses through the real Funnel

Every per-client limit depends on tailscaled writing the visitor's address
into `X-Forwarded-For`. This cannot be tested without Funnel, so check it
right after `--funnel`, **before announcing the URL**, from a device that is
not on the tailnet (e.g. a phone on cellular):

1. **Attribution.** `curl -s -X POST -H 'content-type: application/json' -d '{"email":"probe1@example.com"}' https://<public-host>:10000/api/auth/signup`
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
<deploy-checkout>/scripts/deploy/rollback.sh
```

Turns off Funnel on port 10000 only (`tailscale funnel --https=10000 off`;
other routes are untouched), boots out both agents and removes their plists.
Add `--drop-db` to also drop `nervix_world_demo`. Logs are kept.

## Demo-mode guarantees

`NERVIX_WORLD_PUBLIC_DEMO=1` (see `server/src/public-demo.mjs`):

- **Boot guard.** The API exits non-zero with a clear message if
  `NODE_ENV=test`, if payments would be live (`NERVIXPAY_MODE=live`), if any of
  `NERVIX_WORLD_TEST_SUBSCRIBER`, `NERVIXPAY_AGENT_TOKEN`,
  `NERVIXPAY_WEBHOOK_SECRET`, `NERVIXPAY_BASE_URL`, `AGENT_MODEL_KEY`,
  `SPEECH_KEY`, `RESEND_API_KEY` is set (`FORBIDDEN_ENV` in
  `server/src/public-demo.mjs`; `NERVIXPAY_BASE_URL` is listed because it,
  with the agent token, switches the live payment adapter on), or if `DATABASE_URL` is missing or names a database without `demo`.
- **No payments.** Live payments cannot be built, and every order, payment,
  webhook, agent-checkout-confirm, campaign and membership write route
  (checkout, trial, cancel, the demo adapter) answers `403 demo_disabled`
  (`server/src/routes/public-demo-policy.mjs`), including the simulated demo
  payment events.
- **No Business Passport.** Every passport route (`/me/passport`, `/merchants/:id/passport`
  and its parts, the admin queue, approve and reject) answers
  `403 demo_disabled`, reads included (`PUBLIC_DEMO_DISABLED` and
  `PUBLIC_DEMO_DISABLED_READS`), so no merchant is verified and no outbound
  website check starts from the internet.
- **Demo memberships (off by default).** With `NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1`
  a signed-up, verified, profile-completed player can take one demo
  membership (`POST /memberships/demo`): no money, no order, no payment link,
  `source='demo', is_test=true`, 7 days (`NERVIX_PUBLIC_DEMO_MEMBERSHIP_DAYS`),
  once per player, rate limited per client, and ignored whenever
  `NERVIXPAY_MODE=live`. The safety review is threat T24 in
  `docs/architecture/world-platform.md`.
- **No paid keys.** The model provider, speech, email and payment adapter are
  built from an empty environment: the merchant assistant answers with the
  offline `localProvider` from approved knowledge and the catalogue, and speech
  is captions only (no synthesized voice of any kind).
- **Market Corner feed (on by default).** `GET /market` serves free SemeOS
  trading tips and a market summary to everyone, with no sign-in. The API
  itself reads four public sources that need no key: the SemeOS tips history
  on `raw.githubusercontent.com`, Fear & Greed on `api.alternative.me`, and
  the global market and BTC/ETH/SOL prices on `api.coingecko.com`. It reads
  all four once at boot, then checks the tips every 30 minutes (SemeOS
  publishes about every 12 hours, so a new brief reaches the corner within half
  an hour, with no deploy or restart) and the market data every 4 hours. Each
  source has its own due time (a timer looks at them every minute), and one
  that fails is retried alone 15 minutes later, with or without a request. In
  the answer, `nextRefreshAt` is the sooner of those due times (normally the
  tips' next check) and `market.asOf` is the market data's own age. Nothing from a
  visitor's request goes into these fetches, and browsers never call the hosts
  (CSP `connect-src 'self'`). Each fetch has an 8 s deadline, follows no
  redirect and has a byte cap, and every field is sanitised before it is
  served (`server/src/market-sanitize.mjs`). A failing source keeps its last
  good value and the answer says `stale: true`. To turn every fetch off, set
  `MARKET_FEED_ENABLED=0` in the API plist: `GET /market` then answers with no
  data and the disclaimer.
- **No fixture sessions.** The seed creates no session and deletes every
  `sess_fixture*` row; the session resolver also refuses any `sess_fixture*` id
  for HTTP and presence, so the ids published in this repository are dead.
  The fixture admin is not seeded and any admin role is demoted to player.
- **Seeded accounts cannot be taken over.** A public-demo account is one whose
  id starts with `usr_pub_`. Only public signup creates such ids (random,
  generated on the server, always role `player`; see "Public account ids"
  below). Login codes, the
  on-screen `devCode` and sessions are issued **only** to `usr_pub_` accounts
  with role player, so seeded, fixture, merchant and admin accounts get nothing.
  Signup refuses an email that already exists (`email_taken`) and any reserved
  `.invalid` address (all fixture emails). There is no email provider, so the
  `devCode` is shown on screen; a demo account is only as private as its email
  address is secret, and it is a free explorer account that owns nothing.
- **`POST /session`** writes nothing and ignores any client-chosen `userId`:
  it returns the cookie's user or a throwaway `guest_*` id.
- **Rate limits** (per client; built in every mode, not only the demo):
  signup 5 then 1/min, login 5 then 1/min,
  verify 10 then 2/min, and verify per email 5 then 1 per 2 min, so a 6-digit
  code cannot be brute-forced from many addresses. Independently, a code is
  burned after five wrong tries (`verification_codes.failed_attempts`), so
  even the right code then fails. Only valid emails of at
  most 254 characters become per-email keys; full limiter tables evict their
  least recently used key. The merchant assistant is limited per client as
  well. Anyone can still spend a known email's verify budget (griefing, not
  takeover): that is the price of the brute-force bound.
- **Fail closed.** A sign-in request the proxy cannot attribute to a client
  (loopback with no `X-Forwarded-For`) is refused with `503
  client_unattributed` rather than sharing one budget among all visitors.
- **Presence bounds.** At most 8 open sockets per client address, and a
  socket that has not joined within 10 s is closed, on top of the global cap.
- **Connection limits.** The API accepts 1024 connections in all
  (`NERVIX_API_MAX_CONNECTIONS`), but its per-address cap cannot apply here:
  every client reaches it from the proxy on loopback. So the proxy, which
  knows the client as the address tailscaled wrote into `X-Forwarded-For`,
  limits what it opens on the API (`scripts/deploy/proxy-limits.mjs`): 32
  requests and presence sockets in flight per client address, 256 requests
  and 512 presence sockets in all. Past a limit it answers `429` (that
  client) or `503` (everyone, for that pool) with `Retry-After`. A place is
  held until its API connection is let go, and a request the API answers
  before its body has arrived is cut off upstream with the answer. The numbers
  are constants sized against the API's default total; do not lower
  `NERVIX_API_MAX_CONNECTIONS` under 768 plus some headroom. What this does
  not stop: a client with many addresses (an IPv6 prefix) can fill a pool,
  and others get `503` for API calls or for joining presence until it
  drains; the API itself keeps room. Like every per-client limit, this
  depends on the Funnel go/no-go above.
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
  `<public-host>` (any Funnel or Serve port) can read and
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

## Running the API outside the public demo (`HOST`, Host guard, payments)

These rules come from `server/src/startup-guard.mjs` and apply to dev, staging
and any self-hosted run that is not the public demo.

| Variable | Default | Meaning |
|---|---|---|
| `HOST` | `127.0.0.1` (`DEFAULT_LISTEN_HOST`) | Interface the API listens on (`listenHost`). Loopback names are `127.0.0.1`, `localhost`, `::1`. |
| `RESEND_API_KEY` | unset | Email provider. Unset means sign-in returns the code in the response (`devCode`). |
| `NERVIXPAY_AGENT_TOKEN` + `NERVIXPAY_BASE_URL` (+ `NERVIXPAY_WEBHOOK_SECRET`, `NERVIXPAY_MODE=live`) | unset | Live payments (`payments-config.mjs`). Unset means the demo adapter, whose order events a participant can send. Live membership checkout stays refused (`live_checkout_disabled`) until the NervixPay test-mode round trip. |
| `NERVIX_MEMBERSHIP_*`, `NERVIX_PUBLIC_DEMO_MEMBERSHIP_DAYS` | plan defaults | Membership prices and windows (`server/src/membership-config.mjs`; listed in `world-platform.md` 2.1). An invalid value stops the server at startup. |
| `NERVIX_PASSPORT_RECHECK_HOURS`, `NERVIX_PASSPORT_AUTO_APPROVE`, `NERVIX_PASSPORT_OFFER_NEEDS_DESCRIPTION`, `NERVIX_PASSPORT_ALLOW_RESUBMIT`, `NERVIX_PASSPORT_CHECK_INTERVAL_SECONDS`, `NERVIX_PASSPORT_RESUBMIT_COOLDOWN_HOURS` | 24, `0`, `1`, `1`, 60, 24 | Business Passport defaults (`server/src/passport-config.mjs`, `world-platform.md` 7A): re-check interval, manual admin approval, offer needs a description, a rejected passport may be resubmitted, owner check budget, and how long a rejection holds when nothing changed (a changed part input resubmits at once). An invalid value stops the server at startup. The re-check itself is `node server/scripts/passport-recheck.mjs` (no scheduler is installed). |
| `NERVIX_API_MAX_CONNECTIONS`, `NERVIX_API_MAX_CONNECTIONS_PER_ADDRESS` | 1024, 64 | Open connections the API accepts, in all and per socket address (`server/src/connection-cap.mjs`, threat T30); these apply in the public demo too. Presence sockets are counted in both, so the total must be at least `PRESENCE_MAX_CONNECTIONS` (400) plus 64: raise it together with the presence cap. A connection past a cap is closed unanswered, and refusals are logged as counts, at most one line a minute. Loopback is not counted per address, so **behind the local proxy, where every client arrives from `127.0.0.1`, the per-address cap does not apply**: only the total does, and the proxy's own limits (see "Connection limits" above) are what stop one client. The per-address key is the whole address, so on an API reached directly a client with an IPv6 /64 can rotate past it. An invalid value stops the server at startup. |
| `MARKET_FEED_ENABLED` | `1` | `0` turns the Market Corner feed off (`server/src/market-feed.mjs`): no outbound fetch, and `GET /market` answers with no data. Applies in the public demo too. Any value other than `0` or `1` stops the server at startup. |
| `MARKET_TIPS_URL`, `MARKET_FEAR_GREED_URL`, `MARKET_GLOBAL_URL`, `MARKET_COINS_URL` | the fixed source URLs (`MARKET_SOURCES` in `server/src/market-feed.mjs`) | Point one source elsewhere, for example a fork's own tips history. Each must be an https URL on that source's own host (`raw.githubusercontent.com`, `api.alternative.me`, `api.coingecko.com` for both CoinGecko parts), with no port and no user name or password. Anything else stops the server at startup, and the error names the variable, never the value. `MARKET_TIPS_URL` may name any repository on `raw.githubusercontent.com`, so only an operator should set it; whatever it returns is still sanitised like the default source. |
| `NERVIX_PASSPORT_NERVIXPAY_LOOKUP` | `off` | `live` lets the passport confirm a NervixPay merchant id through the NervixPay API (needs live payments too). With live payments and `off`, every NervixPay part fails closed; without live payments the deterministic demo adapter is used (ids starting `demo_` exist). |

- **Boot guard (`startupRefusal`).** A non-loopback `HOST` is refused unless
  **both** an email provider and live payments are configured; otherwise
  sign-in would hand out `devCode` to the network, or a buyer could mark their
  own order paid. `NODE_ENV=test` is not an exemption off loopback. The
  process exits with `server refused to start: <reason>`.
- **Demo payment routes.** `POST /orders/:id/events`, `/fulfil` and `/refund`
  settle demo payments only in a test run or a loopback devCode run; the
  public demo disables them outright.
- **Host guard (DNS rebinding).** In a run that hands out `devCode` (no email
  provider, not the public demo), the API answers only for its trusted Host
  names (`trustedHosts`, loopback). Any other `Host` header gets
  `421 {"error":"untrusted_host"}` (`hostRefusal` in
  `server/src/routes/write-guard.mjs`). This stops a hostile web page whose
  name resolves to `127.0.0.1` from using the API as same-origin. If you see
  421 locally, open the app via `localhost` or `127.0.0.1`, not a LAN name.
- **Sign-in only for this machine (devCode runs).** The same run answers
  `POST /auth/signup`, `/auth/login` and `/auth/verify` with
  `403 {"error":"devcode_local_only"}` unless the request is from this
  machine: a loopback client address (the right-most `X-Forwarded-For` hop
  when the socket is loopback), every forwarded hop and any
  `X-Forwarded-Host` loopback, no `Forwarded` header, and no `Origin` other
  than a loopback page (`null` is refused). The Vite dev proxy forwards the
  client address (`xfwd`), so the app on `localhost:5173` works, while a Vite
  server reached over the LAN, Tailscale Serve or Funnel is refused. The demo
  payment routes apply the same check and answer `403 demo_only`. To sign in
  from another machine, configure `RESEND_API_KEY`.
- **Writes.** Every write must be `Content-Type: application/json` (415
  otherwise), and a write carrying the session cookie must come from an
  allowed origin (403 `cross_origin`).

## Troubleshooting

| Symptom | Check |
|---|---|
| `install: error: port 2881x is used by another process` | `lsof -nP -iTCP:28810 -sTCP:LISTEN`; the script never stops a process it does not own |
| API agent keeps restarting | `tail ~/Library/Logs/nervix-world-demo/api.err.log`; a line `public demo refused to start: ...` names the unsafe setting |
| `migration NNN_... : ERROR: ... already exists` | an earlier install was killed after that migration committed but before its ledger row; record it: `psql -h /tmp -d nervix_world_demo -c "INSERT INTO nervix_deploy_migrations (filename) VALUES ('NNN_....sql')"`, then install again |
| `has a schema but no deploy ledger` | the database was created by hand; `rollback.sh --drop-db`, then install again |
| Page loads, no other players / presence fails | `PRESENCE_ALLOWED_ORIGINS` must equal the public origin; check `web.err.log` and that Funnel forwards WebSockets |
| API answers `421 untrusted_host` | a devCode run only serves loopback Host names; use `localhost`/`127.0.0.1`, or configure email (see the `HOST` section) |
| Sign-in answers `403 devcode_local_only` | a devCode run serves sign-in only to this machine; open the app on `localhost`/`127.0.0.1` without another proxy in front, or configure `RESEND_API_KEY` |
| Sign-in answers `503 client_unattributed` | tailscaled is not sending `X-Forwarded-For`; see Go/no-go above |
| Market Corner shows no data, or `stale: true` | `grep 'market feed' ~/Library/Logs/nervix-world-demo/api.err.log`: each failed source logs `market feed: <part> failed (<code>)`, for example `timeout`, `http_429`, `too_large`, `off_shape` or `ENOTFOUND`; `curl -s http://127.0.0.1:28811/api/market` shows `refreshedAt` and `nextRefreshAt` |
| Agent status | `launchctl print gui/$(id -u)/com.nervix.world.demo-api` |
| Funnel status | `tailscale funnel status` |
| Local health | `curl -s http://127.0.0.1:28811/api/health` and `curl -s -H 'Cookie: nervix_session=sess_fixture_admin' http://127.0.0.1:28811/api/me` (must say `signed_out`) |
