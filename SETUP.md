# Setup

## Prerequisites

- Node.js 20+ (verified: v26.13.0) and pnpm 10 (verified: 10.32.1)
- Blender 5.3.0 (verified)
- PostgreSQL 14+ with `pgcrypto`

## App

```sh
cd app
pnpm install --store-dir "$PWD/../.pnpm-store"   # a workspace-local store avoids touching the global one
pnpm dev        # http://localhost:5173
pnpm build      # tsc --noEmit && vite build  (verified green)
```

The app shows an **Enter the city** gate first, so the interface paints before three.js loads; the 3D scene is a lazy chunk. It then loads the district from `public/slice/manifest.json`, and the plaza is the Blender arrival square named by its `runtime_layout.plaza`. There is no runtime blockout any more (E1): if the manifest has no arrival square, the app shows an error alert over a plain dark room.

The client talks to the demo API at `http://localhost:8787` (override with `VITE_API_URL`). Start the API first; the HUD shows "demo API connected" or "API offline — blockout only". The side panel holds the account card (role-aware: an admin also gets the Admin panel with suspend/reinstate and the audit trail), the merchant workspace, orders, advertising and the merchant's AI employee; it also holds the account card (email → 6-digit code → verified) and the merchant's AI employee: ask a question, and a confirming action (checkout, support) requires an explicit **Confirm**.

Checkout: the Orders panel lists the player's orders and offers **Pay (demo)** then **Fulfil**; outcomes are simulated and a redirect is never treated as proof of payment.

The Lost Seals quest: progress is sequential and persisted per user; walk up to a seal marker and press **E** to collect it. Three seals complete the quest — no purchase required.

Multiplayer presence uses `ws://localhost:8787/presence` (override with `VITE_WS_URL`). Other players in the district appear as capsules; the status pill shows `presence live (n)`. Presence carries public position only — merchant conversations are never broadcast.

## Server

```sh
cd server
node --test test/     # 31 tests, verified green
node seed/demo-merchants.mjs | psql "$DATABASE_URL" -v ON_ERROR_STOP=1

# runnable demo API (in-memory, zero dependencies)
PORT=8787 node src/index.mjs
curl -s localhost:8787/health
```

Demo endpoints: `POST /session`, `POST /auth/signup`, `POST /auth/login`, `POST /auth/verify`,
`POST /merchants/provision`, `GET /catalog`,
`POST /orders`, `POST /orders/:id/events`, `POST /orders/:id/fulfil`,
`POST /agent/:propertyId/message`, `POST /agent/:propertyId/confirm`,
`POST /campaigns`, `POST /campaigns/:id/{request-payment,pay,tick,pause,resume,cancel}`,
`GET /placements/:id/servable`, `GET /quests/lost-seals`, `GET /progress?userId=…`, `POST /progress`,
`GET /placements`, `GET /campaigns`, `GET /admin/merchants`, `POST /admin/merchants/:id/suspend|reinstate`, `GET /admin/audit` (admin role required), `GET /apps`, `GET /merchants/:id/apps`, `POST/DELETE /merchants/:id/apps/:appId/connect`, `GET/POST /merchants/:id/knowledge`, `POST /merchants/:id/knowledge/:kid/approve`, `GET /orders?buyerId=…`, `GET/POST /merchants/:id/products`, `PATCH /merchants/:id/agent`, `PATCH /merchants/:id/appearance`.

## Database

Verified on PostgreSQL 16.15 (Homebrew) at `/tmp:5432`, database `nervix_world`.

```sh
createdb -h /tmp nervix_world
psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1 -f server/db/migrations/001_init.sql
psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1 -f server/db/migrations/002_text_ids.sql
psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1 -f server/db/migrations/003_users_text.sql
psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1 -f server/db/migrations/004_merchants_text.sql
psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1 -f server/db/migrations/005_conversations.sql
psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1 -f server/db/migrations/006_campaigns_text.sql
psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1 -f server/db/migrations/011_refunds.sql
node server/seed/demo-merchants.mjs | psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1
```

Migrations 002–004 convert `orders.id`, `properties.id`, `users.id` and `merchants.id` to `text`
so the application's stable ids (`ord_1`, `prop_<hash>`, `mer_1`) persist verbatim.

## Persistence

Set `DATABASE_URL` to switch the API from the in-memory store to Postgres:

```sh
DATABASE_URL="postgresql:///nervix_world?host=/tmp" PORT=8787 node server/src/index.mjs
```

Verified: order created → `payment_created` → `payment_succeeded` lands as `paid` in the
`orders` table, and `GET /orders/:id` returns it with items **after a process restart**.

## Environment variables

Copy `.env.example` to `.env` and fill in. **No key is committed.** The NervixPay values stay empty until the live integration inputs exist (see `server/src/nervixpay.demo.mjs`).

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `NERVIXPAY_MODE` | `demo` (default) or `live` |
| `NERVIXPAY_BASE_URL` | live only |
| `NERVIXPAY_MERCHANT_ID` | live only |
| `NERVIXPAY_SIGNING_KEY` | live only, server-side |
| `NERVIXPAY_WEBHOOK_SECRET` | live only, server-side (a test run may pass a secret it generated; other demo runs sign with a random per-process secret) |
| `NERVIX_MEMBERSHIP_PRICE_{CREATOR,MERCHANT,BOTH}_MINOR`, `NERVIX_MEMBERSHIP_{CURRENCY,NETWORK,PERIOD_DAYS,TRIAL_DAYS,GRACE_DAYS,CHECKOUT_TTL_MINUTES}` | membership config overrides (defaults: 299 / 799 / 999 USDC cents, polygon, 30, 30, 14, 60); validated at startup |
| `NERVIX_PASSPORT_{RECHECK_HOURS,AUTO_APPROVE,OFFER_NEEDS_DESCRIPTION,ALLOW_RESUBMIT,CHECK_INTERVAL_SECONDS,RESUBMIT_COOLDOWN_HOURS}` | Business Passport config overrides (defaults: 24 h, `0` manual approval, `1`, `1`, 60 s, 24 h); validated at startup |
| `NERVIX_PASSPORT_NERVIXPAY_LOOKUP` | `off` (default) or `live`: confirm passport NervixPay ids through the NervixPay API (live payments only; the endpoint must be confirmed first). Demo and test runs use the deterministic demo adapter |
| `NERVIX_PASSPORT_TEST_ZONE` | Test runs only (`NODE_ENV=test`, never the public demo): a JSON file of DNS TXT records the passport website check reads instead of DNS; the homepage is then never fetched. The Playwright config sets it per API port |
| `NERVIX_PUBLIC_DEMO_MEMBERSHIPS`, `NERVIX_PUBLIC_DEMO_MEMBERSHIP_DAYS` | public demo only: `1` lets each player take one demo membership (default off; 7 days) |
| `OPENPLAYERS_ENTRY_MIN_CHIPS`, `OPENPLAYERS_DEMO_CHIPS` | casino reception: chips needed to take a poker seat (default 1000) and the simulated chip stack of every signed-in player (default 5000). Demo only: OpenPlayers has no balance endpoint yet. An invalid value stops startup |
| `AGENT_MODEL_BASE_URL`, `AGENT_MODEL_KEY` | merchant AI employee provider |
| `SPEECH_BASE_URL`, `SPEECH_KEY` | optional voice |
| `RESEND_API_KEY`, `EMAIL_FROM` | optional email delivery |
| `NERVIXPAY_AGENT_TOKEN` | live NervixPay agent credential |

## Identity

`POST /auth/signup` creates an unverified user and a single-use 6-digit code (hashed at rest,
10-minute expiry). `POST /auth/login` issues a new code. `POST /auth/verify` consumes it and
marks the user verified.

**The API returns `devCode` because this is the demo.** In production the code is emailed and
never returned; matching an email alone never grants access to an existing account.

## What is demo

- Session/identity (local demo session, no real email verification)
- NervixPay adapter (simulated outcomes)
- Merchant data (seed only)

A browser redirect or an agent statement is never treated as proof of payment.

### Live payment-link registration
Set the server-only secret `WORLD_REGISTRY_URL` to the insert-only writer connection
for the **receiver's existing database**. This is separate from the game's
`DATABASE_URL`. The receiver owns the `world_payment_links` table: UUID
`payment_link_id`, unique `game_order_id`, positive `expected_minor`, and
`is_test`. The game writes live rows only. Preserve the secret across deployments;
do not put it in the client. Demo checkout needs no registry. If a registry write
fails after the provider creates a link, the server withholds the URL; reconcile
that unused provider link before manually retrying.



## Live NervixPay (configured)

Credentials live in `~/.config/nervixpay/nervix-world.env` (mode `live`, merchant `DansiDanutz`,
agent token expires 2026-12-04). The server uses the live adapter automatically when
`NERVIXPAY_AGENT_TOKEN` and `NERVIXPAY_BASE_URL` are set.

Verified: a real payment link was created at `https://nervixpay.live/l/<id>`, and a signed
`payment.paid` webhook (HMAC-SHA256 over `t.body`) returned `{"ok":true,"state":"paid"}` both
locally and through a public `cloudflared` tunnel registered with `POST /api/v1/webhook`.

The tunnel URL is ephemeral; re-register after a restart:

```sh
cloudflared tunnel --url http://localhost:8787
curl -X POST "$NERVIXPAY_BASE_URL/api/v1/webhook" \
  -H "Authorization: Bearer $NERVIXPAY_AGENT_TOKEN" -H 'content-type: application/json' \
  -d '{"url":"<tunnel-url>"}'
```



## Email delivery (configured)

`RESEND_API_KEY` is set in `~/.config/nervixpay/nervix-world.env`; verification codes are emailed
and `devCode` is `null`. Verified: signup returns `{ emailed: true, devCode: null }`.

The sender is `no-reply@nervix.space` — the domain verified under this Resend key's account
(`GET /domains` → `nervix.space verified`, `openplayers.live not_started`). `nervixpay.live` belongs to a
different Resend account and returns 403 for this key.
