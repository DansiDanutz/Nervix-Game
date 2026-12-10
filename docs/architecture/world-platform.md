# Nervix World Platform Architecture (plan of record)

Paths are relative to the repository root. Migration numbers are assigned **only** in [`server/db/migrations/README.md`](../../server/db/migrations/README.md); the numbers below mirror it, and the README wins on any conflict. Deployment and the public demo are in [`DEPLOY.md`](../../DEPLOY.md); contributor rules are in [`AGENTS.md`](../../AGENTS.md).

The status of every milestone, with its next action, is in section 10.0 (Plan of record). It replaced `docs/BUILD_PLAN.md` on 2026-11-30.

**The one rule.** The client is open source and untrusted. The server enforces every rule: identity, prices, payment state, entitlements, ownership, counters and rewards. Anything the browser sends (including what an app iframe, an agent tool or `localStorage` produces) is input to validate, never a decision.

Code is cited by function or module name, not by line number. Placeholders: `<repo>` is a checkout of this repository, `<public-host>` the public demo hostname, `<domainA>` the world domain, `<domainB>` the separate apps/assets domain.

## Glossary

| Term | Meaning |
|---|---|
| **A01** | The reference camera and judged visual rubric for the arrival square (`docs/art-direction/`, `scripts/compare_a01.py`). |
| **B5** | Milestone "second street or district" (section 10.0); owns migration 020. |
| **Business Passport** | The proof a merchant must hold before a house opens: a NervixPay account, a verified website and one real offer (section 7A). |
| **Capability token** | A short-lived, HMAC-signed token minted by the server for one app install and held only by the host page; never given to the app iframe. |
| **Counter App** | A no-code app tier: the host renders declared widgets and the **server** runs their rules (counters, bookings, rewards). |
| **Booth App** | A sandboxed iframe app with creator code (Later, Appendix A). Untrusted by construction. |
| **CT6** | Old build-plan item "camera zoom" (merged as PR #9; section 10.0). |
| **Deed** | The merchant onboarding flow: plan, plot hold, construction site, draft, publish. |
| **devCode** | The sign-in code returned in the HTTP response when no email provider is configured. Safe only when nobody else can reach the API. |
| **K1-K4** | Blender kits: K1 characters, K2 houses and interiors, K3 product displays, K4 furniture/decor/facade parts (planned, M6). |
| **Night Shift** | The nightly job that bakes recipes into assets and publishes a world release (M8). |
| **Recipe** | A declarative, schema-validated spec (avatar, house design, creator asset). The server stores recipes; the pipeline bakes them. No uploaded geometry. |

## 0. How this architecture was chosen

Three proposals were scored 1-10 on five criteria.

| Proposal | Fit to code | Security | Uniqueness | Player/merchant delight | Incremental delivery | Total |
|---|---|---|---|---|---|---|
| A. Recipes, Counter Apps and the Night Shift | 9 | 8 | 10 | 7 | 9 | **43** |
| B. Trust-First Architecture | 8 | 10 | 6 | 5 | 8 | 37 |
| C. Player and Merchant Experience ("Walk in, Dress up, Set up shop") | 8 | 8 | 8 | 10 | 8 | 42 |

Reasons:
- **A wins as the base.** "Creators author recipes, the city bakes them" fits the existing whitelist validators, K1/K2/K3 manifests and Blender kit scripts best, and it explains why the world can improve every night without breaking anyone's house. Its no-code Counter Apps and per-house keep-yesterday rollback are the strongest ideas across all three.
- **B is the strongest on security** but turns `resolveLevel` async across every guard (high churn, and a missed `await` grants BUILD). Grafted from B: host-held capability tokens, the quarantine/process-worker asset path, a separate registrable domain for apps and assets, browser-side hash checks, CSRF and security headers, non-2xx webhook responses, a single webhook dispatcher, `resolveLevel` kept synchronous by preloading.
- **C has the best experience design.** Grafted from C: the construction site, the Deed flow with draft-before-verification, 60-second character creation on a curated palette, in-house Build Mode with snap points, the Morning Gazette and merchant build reports, diegetic discovery (Directory Board, `/h/:slug`, open-now glow), a route-classification test for public demo, and item-level fallback.

**Scope discipline.** Nothing beyond M9 is built before one real merchant pays. Booth Apps, the template marketplace, baked lighting and the desktop shell are in Appendix A (Later).

## 1. Vision: what makes Nervix World unique

Nervix World is a walkable city where every shop is a real merchant's house, every visitor has a character they made, and the city itself gets better every night.

1. **Recipes, not uploads.** Avatars, houses and creator assets are declarative, versioned, schema-validated specs. The Night Shift bakes them at house quality. When the kits improve, every house improves overnight.
2. **A coherent city by construction.** Houses use only curated catalogue parts (Blender-generated and CC0), quantised transforms and server-enforced budgets.
3. **Apps inside the shop, rules on the server.** Counter Apps attach to anchors (counter screen, shelf slot, NPC station); anything with value (stamps, bookings, rewards) is counted and redeemed by the server.
4. **Commerce always happens in the host.** Apps and agents can only propose a purchase. The host's confirm panel and the server's NervixPay flow complete it.
5. **Real businesses only.** A house opens only with a Business Passport: a NervixPay account, a proven website and one real offer.
6. **Paying unlocks tools, not authority.** Membership raises the access level only through a signed webhook. Editing a live house still requires a verified merchant record owned by the session user.
7. **Discovery that cannot be bought.** Ranking comes from server-side verified footfall and ratings from verified visitors only.

## 2. Roles, plans and entitlements

### 2.1 Plans

All prices are server configuration, settled in USDC through NervixPay. Each paid plan's first month is free (`trial_days`, default 30, once per user per entitlement kind). **As built (M3):** the price authority is `server/src/membership-config.mjs` (`MEMBERSHIP_DEFAULTS`, overridable per value by env, validated at startup: an invalid value stops the server and names the variable, never its value). The server upserts the `membership_plans` rows from that config before the first order or grant, and every order copies its price from the config; the client only names a plan id. Env overrides: `NERVIX_MEMBERSHIP_PRICE_{CREATOR,MERCHANT,BOTH}_MINOR` (1-100000 cents; Both may not exceed Creator plus Merchant), `NERVIX_MEMBERSHIP_CURRENCY` (USDC only), `NERVIX_MEMBERSHIP_NETWORK` (polygon only), `NERVIX_MEMBERSHIP_PERIOD_DAYS` (1-366, default 30), `NERVIX_MEMBERSHIP_TRIAL_DAYS` (0-90, default 30), `NERVIX_MEMBERSHIP_GRACE_DAYS` (0-60, default 14), `NERVIX_MEMBERSHIP_CHECKOUT_TTL_MINUTES` (5-1440, default 60), `NERVIX_PUBLIC_DEMO_MEMBERSHIP_DAYS` (1-30, default 7).

| Plan | Price / month | Grants | Default |
|---|---|---|---|
| Free | $0 | nothing (no row) | every player |
| Creator | $2.99 | `creator_membership` | |
| Merchant | $7.99 | `merchant_membership` | |
| Both | $9.99 | `creator_membership` + `merchant_membership` | |

### 2.2 Roles

| Role | How you get it | Level (`entitlement.mjs`) | Can do |
|---|---|---|---|
| **Visitor** | Opens the page, no account | `signed_out` | Walk the plaza, enter published houses, make a character locally, read Gazette and Directory Board, view Counter Apps |
| **Player** | Signs in with an emailed code | `explore` / `browse` (completed profile) | Save the character, chat, follow shops, rate after a verified visit, buy goods, use Counter Apps, start membership checkout (`browse` only) |
| **Merchant member** | Active `merchant_membership` from the signed webhook (or trial) | `build` | Hold a plot, edit a **draft** house, upload product photos, configure Counter Apps, build a Business Passport. With an **approved passport and verified merchant**: publish the house, sell live listings, buy creator assets |
| **Creator member** | Active `creator_membership` | flag on the preloaded user (`resolveMembership(...).creator`: `member` plus the capability flags `CREATOR_CAPABILITIES` in `membership.mjs`, unused until M12), level unchanged | List recipe assets in the Creator Asset Market (M12), receive payouts |
| Admin | Seeded operator account | separate admin guard | Verify/suspend merchants, decide passports, moderate media and assets, roll back world builds |

Rules:
- `resolveLevel` stays the single level gate and stays **synchronous**: the session resolver preloads the user's active entitlement rows (one indexed query) and attaches them to the user object. As built: `resolveUser` (`routes/guards.mjs`) adds `memberships` (from `listMembershipRows`) to a new user object, and `subscriptionState` (`entitlement.mjs`) turns them into BUILD when the merchant kind is active or on trial (Merchant or Both). `/me` keeps its shape; `subscription.source` is the membership's source (`nervixpay`, `trial`, `demo`) when a membership grants BUILD, else `unavailable` as before.
- Write authority stays in `house-authority.mjs`. Two new authorizers are mapped explicitly per route by a test:
  - `authorizeDraftEdit`: `build`, owner match, merchant `pending` or `verified`, not suspended.
  - `authorizePublish`: everything in `authorizeHouseEdit` (verified merchant, owner and merchant ids match) **plus** an active merchant membership **plus** an `approved` Business Passport.
- `authorizeHouseEdit` keeps its meaning for live-profile edits.

### 2.3 Membership lifecycle

| State | Condition | Effect |
|---|---|---|
| **trial** | `source='trial'` row active | Same as active. One trial per user per kind and test flag (unique index on `(user_id, kind, is_test)`): a demo or test trial is never honoured in live mode (T8), so it never uses up the real one. Opening a house still needs a passport, which bounds trial abuse |
| **active** | `revoked_at IS NULL AND now() BETWEEN starts_at AND ends_at` | Level `build` (merchant) / `isCreator` (creator) |
| **renewal** | A new paid membership order while active or in grace | New entitlement row with `starts_at = max(now, latest ends_at)`, serialized per user (section 4.1). NervixPay has no subscription primitive, so renewal is a re-purchase with reminders at T-7 and T-1 days. Chaining only looks at rows with the same `is_test` flag, so a demo window never delays or extends a paid one |
| **cancelled** | `POST /memberships/cancel` sets `entitlements.cancelled_at` on live and future windows and expires a pending order | Still active until `ends_at` (`cancelAtPeriodEnd: true`), then grace as usual. Nothing auto-renews anyway; the mark stops renewal prompts |
| **grace** | `ends_at < now() <= ends_at + GRACE` (default 14 days) | Level drops to `browse`, edits stop. House stays published and read-only |
| **lapsed** | After grace | Nightly job sets `properties.stage='closed'`, unpublishes, audits. Designs, media, apps and plot binding are kept |
| **revoked** | Refund or chargeback sets `revoked_at` | Immediate drop, no grace |
| **demo** | Local demo adapter (`POST /memberships/demo/pay`) | `source='demo', is_test=true` through the same signed code path; ignored whenever `NERVIXPAY_MODE=live` |
| **public demo** | `public-demo.mjs` mode | Checkout, trial, cancel, the demo adapter, the webhook, plot hold, publish, passport, upload and market routes are `PUBLIC_DEMO_DISABLED` |
| **public demo membership** | `POST /memberships/demo`, public demo only, `NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1` (default off) | One per user: `source='demo', is_test=true`, no order and no payment link, 7 days (config). Ignored whenever `NERVIXPAY_MODE=live`. Safety review: T24 |

A redirect back from NervixPay is never proof of payment; the client polls `GET /me/membership`. **Hard gate:** M3 does not start until a production email provider is configured (otherwise sign-in hands out devCode and membership accounts can be taken over). As built, the M3 server side runs only on the demo adapter: live membership checkout answers `403 live_checkout_disabled`, so the gate now applies to switching live mode on, together with the NervixPay test-mode round trip (section 10, M3).

## 3. System architecture

```mermaid
flowchart LR
  subgraph Browser["Player browser (untrusted)"]
    Host["Host app (React + R3F)<br/>world.&lt;domainA&gt;"]
  end

  subgraph Server["Game server (node:http, server/)"]
    Routes["Route table + dispatch<br/>CSRF, Host guard, headers, demo policy"]
    Auth["Sessions / resolveUser<br/>entitlement.mjs / house-authority.mjs"]
    Member["memberships + payments-webhook"]
    Passport["business passport checks"]
    Design["house-design / avatar-spec validators"]
    Media["media upload + quarantine"]
    AppReg["counter app registry + rules"]
    Market["creator asset market"]
    Release["world release API"]
  end

  Worker["Process worker<br/>(child proc, no network)"]
  DB[("Postgres")]
  Quar[("Quarantine store<br/>never served")]
  Assets[("Content-addressed asset store<br/>assets.&lt;domainB&gt;/a/&lt;sha256&gt;")]
  Pay["NervixPay"]
  Web["Merchant website<br/>(DNS TXT / meta tag)"]

  subgraph Night["Night Shift (launchd)"]
    Snap["snapshot (read-only role)"] --> San["sanitize"] --> Bl["Blender headless<br/>allowlisted ns_*.py"] --> Chk["checks"] --> Pub["publish / keep-yesterday"]
  end

  Host -- "cookie, JSON" --> Routes
  Routes --> Auth & Member & Passport & Design & Media & AppReg & Market & Release
  Member <-- "server-only" --> Pay
  Pay -- "signed webhook" --> Member
  Passport -- "SSRF-guarded fetch" --> Web
  Media --> Quar --> Worker --> Assets
  Host -- "GLB/KTX2 (hash-checked)" --> Assets
  Server <--> DB
  Snap --> DB
  Pub --> Assets
  Pub --> DB
```

### Components

| Component | Location | Status |
|---|---|---|
| Game server | `server/src/` | Reused. New route modules: `memberships`, `passports`, `plots`, `designs`, `media`, `apps`, `market`, `release`, `social` |
| Webhook dispatcher | `server/src/payments-webhook.mjs` (extracted from `applyWebhook` in `routes/orders.mjs`) | New; one raw-body route, dispatch by `world_payment_links.subject_kind` |
| Membership logic | `server/src/membership.mjs` (pure: price, active, next state) | New |
| Passport checks | `server/src/passport.mjs` (pure state) + `server/src/passport-fetch.mjs` (DNS/HTTP probe) | New |
| Validators | `avatar-spec.mjs`, `house-design.mjs`, `app-manifest.mjs`, `asset-recipe.mjs`; schemas in `shared/contracts/*.schema.json` | New, same whitelist style as `validateHouseProfile` |
| Asset worker | `server/src/assets/process-worker.mjs` (child process, memory cap, no network, no DB creds) | New |
| Asset store | `var/assets/<sha256>.<ext>`, served at `assets.<domainB>` (locally a second port) | New; never in git |
| Night Shift | `pipeline/nightshift/*.mjs`, `blender/scripts/ns_*.py` | New |
| Client panels | `app/src/features/*`, registered in `features/registry.ts` | Reused registry |

## 4. Data model

All migrations are plain SQL in `BEGIN/COMMIT`, recorded in the migrations README and in `nervix_deploy_migrations`. Composite `(merchant_id, owner_id)` FKs follow the 015/017 pattern on every merchant-owned table. Ids are `text` (migrations 002-004).

| Migration | Milestone | Tables / columns |
|---|---|---|
| `021_trust_fixes.sql` | M1 | `campaigns.owner_id` with composite FK; `merchants.agent_config jsonb` |
| `022_code_attempts.sql` | M1 | `verification_codes.failed_attempts` (H1: a code burns after five wrong tries) |
| `023_avatar_specs.sql` | M2 | `avatar_specs(hash pk, spec jsonb, spec_version int, created_at)`; `user_avatars.spec_hash` (legacy `preset` kept, read via `presetToSpec`) |
| `024_memberships.sql` | M3 | Exact DDL in 4.1 |
| `025_merchant_onboarding.sql` | M3/M4 | `merchants.status text check in ('pending','verified','suspended')` (backfilled), `merchants.created_via`; `merchant_verifications(merchant_id, method, result, actor, at)`; `plot_holds(plot_id pk, user_id, merchant_id, expires_at)`; `properties.slug unique`, `properties.stage check in ('construction','open','closed')`, `published_at`, `published_by` |
| `026_business_passport.sql` | M14-lite (with M4) | Section 7A |
| `027_house_designs.sql` | M5 | `house_designs(id pk, property_id fk, version int, status check in ('draft','published','archived'), schema_version, spec jsonb, spec_hash, created_by, created_at, published_at, unique(property_id, version))`; one `draft` and one `published` per property; `properties.current_design_id`; backfill v1 |
| `028_catalog_parts.sql` | M6 | `catalog_parts(part_id pk, kit, kind, glb_sha256, tri_count, bounds jsonb, license, provenance jsonb, district_styles text[], active)` seeded from the K4 manifest |
| `029_product_media.sql` | M7 | `assets(...)` with status `quarantined → processing → pending_review → approved/rejected/taken_down`; `listing_assets`; `asset_quotas`; `moderation_cases`; view `listings_unified` |
| `030_world_builds.sql` | M8 | `world_builds`, `build_items`, `world_release` (single row), `asset_objects`; role `nervix_pipeline` with SELECT on `v_ns_*` views only |
| `031_counter_apps.sql` | M9 | `apps(app_id pk, owner_merchant_id, owner_id, slug unique, tier check in ('counter'), suspended_at)`; `app_versions(..., manifest jsonb, manifest_hash, review_status, unique(app_id, semver))`; `app_installs(install_id pk, property_id, app_version_id, anchor_id, config jsonb, pinned, unique(property_id, anchor_id))`; `app_shop_kv(install_id, key, value jsonb, bytes, pk(install_id, key))` (owner-written only); `app_counters(install_id, subject, counter, value int, pk(...))`; `app_counter_events(id pk, install_id, subject, counter, delta, cause_kind check in ('order_paid','owner_confirm','reward_redeemed'), cause_id, at, unique(install_id, cause_kind, cause_id, counter))` |
| `032_social_discovery.sql` | M11 | `shop_follows`, `guestbook_entries`, `shop_events`, `house_visit_daily` (no user ids), `verified_visits`, `house_ratings` |
| `033_creator_assets.sql` | M12 | Section 7B |
| `034_journal_entries.sql` | W4 | `journal_entries(user_id fk users on delete cascade, landmark_id, found_at, pk(user_id, landmark_id))`; `landmark_id` is an id from `shared/contracts/landmarks.json`, checked by the server (`journal.mjs`), shape-checked in the table |

Deliberately **not** built (L7): `app_rate_counters` and `app_token_revocations`. One API process runs today; the in-memory `client-limiter.mjs` is enough, and capability tokens live 10 minutes with every call rechecking the install. Postgres counters come only with a second instance.

### 4.1 Memberships (`024_memberships.sql`)

**Decision: a separate `membership_orders` table, not `orders` with a nullable `merchant_id`.** A membership is bought before any merchant exists, and `orders.merchant_id` is `NOT NULL` with an FK that goods code relies on. More importantly, every goods path (`POST /orders/:id/events` with `demoVerify`, `/fulfil`, `/refund`, the `ledger.mjs` state machine with its `fulfilled` state) takes an order id. Keeping memberships in their own table makes them unreachable from those paths by construction (C1), with no relaxed constraint and no `kind` check to forget. The buyer column is `buyer_id`, matching `orders`.

```sql
BEGIN;

CREATE TABLE membership_plans (
  id            text PRIMARY KEY,                      -- 'creator','merchant','both'; Free has no row
  name          text NOT NULL,
  grants        text[] NOT NULL CHECK (cardinality(grants) > 0
                  AND grants <@ ARRAY['creator_membership','merchant_membership']::text[]),
  price_minor   integer NOT NULL CHECK (price_minor > 0),   -- US cents; USDC settles 1:1
  currency      text NOT NULL DEFAULT 'USDC',
  network       text NOT NULL DEFAULT 'polygon',
  period_days   integer NOT NULL DEFAULT 30 CHECK (period_days > 0),
  trial_days    integer NOT NULL DEFAULT 30 CHECK (trial_days >= 0),
  active        boolean NOT NULL DEFAULT true
);
INSERT INTO membership_plans (id, name, grants, price_minor) VALUES
  ('creator',  'Creator',  ARRAY['creator_membership'], 299),
  ('merchant', 'Merchant', ARRAY['merchant_membership'], 799),
  ('both',     'Both',     ARRAY['creator_membership','merchant_membership'], 999);

CREATE TABLE membership_orders (
  id            text PRIMARY KEY,
  buyer_id      text NOT NULL REFERENCES users(id),
  plan_id       text NOT NULL REFERENCES membership_plans(id),
  price_minor   integer NOT NULL CHECK (price_minor > 0),  -- copied from the plan at checkout
  currency      text NOT NULL,
  network       text NOT NULL,
  is_test       boolean NOT NULL,
  state         text NOT NULL DEFAULT 'pending'
                  CHECK (state IN ('pending','paid','refunded','expired')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX membership_orders_one_pending ON membership_orders (buyer_id) WHERE state = 'pending';

-- One registry for every NervixPay link the server created; the webhook resolves only through it.
CREATE TABLE world_payment_links (
  payment_link_id text PRIMARY KEY,
  subject_kind  text NOT NULL CHECK (subject_kind IN ('order','membership','campaign')),
  subject_id    text NOT NULL,
  expected_minor integer NOT NULL,
  currency      text NOT NULL,
  network       text NOT NULL,
  is_test       boolean NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subject_kind, subject_id)
);

-- payment_events stays the dedupe table (event_id PK); it now covers non-goods subjects.
ALTER TABLE payment_events ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE payment_events
  ADD COLUMN payment_link_id text REFERENCES world_payment_links(payment_link_id),
  ADD COLUMN payload_hash text,
  ADD COLUMN signature_t bigint;

ALTER TABLE entitlements
  ADD COLUMN membership_order_id text REFERENCES membership_orders(id),
  ADD COLUMN starts_at   timestamptz,
  ADD COLUMN ends_at     timestamptz,
  ADD COLUMN revoked_at  timestamptz,
  ADD COLUMN source      text CHECK (source IN ('nervixpay','trial','demo','admin_grant')),
  ADD COLUMN is_test     boolean NOT NULL DEFAULT false,
  ADD COLUMN source_event_id text UNIQUE,
  ADD CONSTRAINT entitlements_membership_window CHECK (
    kind NOT IN ('creator_membership','merchant_membership')
    OR (starts_at IS NOT NULL AND ends_at > starts_at AND source IS NOT NULL));
CREATE UNIQUE INDEX entitlements_one_trial ON entitlements (user_id, kind, is_test) WHERE source = 'trial';
CREATE INDEX entitlements_user_kind_ends ON entitlements (user_id, kind, ends_at DESC);

COMMIT;
```

**As built in `024_memberships.sql`** (the DDL above, plus):
- `entitlements.cancelled_at` for cancel at period end (section 2.3);
- `entitlements_one_public_demo`: a unique index on `(user_id, kind)` for `source='demo'` rows without an order (public demo memberships; the route also allows one grant per user);
- `entitlements_demo_is_test`: a `demo` row is always `is_test`.
- `entitlements_user_kind_ends` is not partial (the first draft had `WHERE revoked_at IS NULL`): the session preload reads revoked rows to report `revoked`, so a partial index could not serve it and every authenticated request scanned `entitlements`. A test checks the preload's plan.
- `membership_orders.paid_transaction_id`: the NervixPay transaction that granted the order, written by the `pending → paid` CAS. Only a refund of that transaction revokes (table below); a refunded double payment does not.
- The pre-M3 `link-registry.mjs` writes a different `world_payment_links` table in the separate registry database (`WORLD_REGISTRY_URL`, goods); the table above lives in the game database. The goods links move here when goods are wired to this dispatcher.
- 024 lands before M2's 023: see the out-of-order note in the migrations README.

**Webhook contract** (`POST /webhooks/nervixpay`, header `x-nervixpay-signature: t=<unix>,v1=<hex>`, HMAC-SHA256 of `<t>.<raw body>`, 300 s tolerance; see `verifyWebhook` in `nervixpay.live.mjs`). The adapter supports only `payment.paid` today; refund and expiry event names are **assumed** and must be confirmed in the M3 NervixPay test-mode round trip before live mode. Every rejection returns non-2xx and is written to `audit_events` (event id and code only), never to `payment_events`, so a later valid redelivery is not mistaken for a duplicate.

As built (`server/src/payments-webhook.mjs`, `nervixpay-signature.mjs`, `store/memberships.mjs`, `membership.mjs`):
- **Signature rejections are logged, not audited.** An unsigned request is anyone on the internet; auditing it would let them write rows at will. Every *signed* rejection (bad payload, unknown link, mismatch, unsupported subject) is audited.
- **Admin refund queue**: the `audit_events` rows whose `detail.refundQueue` is true (a double payment, or a payment on an expired or refunded order). There is no admin screen for it yet.
- **Checkout expiry**: a pending order expires after `checkoutTtlMinutes` (default 60), lazily on the buyer's next checkout or by `/memberships/cancel`; the checkout handle's `expiresAt` is derived from the same value. Nothing cancels the NervixPay link yet (demo links are placeholders); once live links exist, expiring the order must also expire the link, and until then a late payment lands in the refund queue (row above).
- **Refund payload (assumed):** a `payment.refunded` delivery names the transaction it refunds in `transactionId`. The test-mode round trip must confirm this before live mode; if NervixPay sends its own refund id instead, every refund lands in the `refund_of_duplicate` row (nothing revoked, admin queue) until the matching is adapted.
- **Event id** = `nervixpay:<event>:<NervixPay orderId>:<transactionId>`. NervixPay retries one delivery with the same body and asks receivers to be idempotent by order id; a second payment on the same order carries a new transaction id and lands in the double-payment row.
- **Amount check**: NervixPay settles a randomised payable amount (`amountReceived` is the exact amount, a little above the price), so the check is `floor(amountReceivedBaseUnits / 10^4) >= expected_minor` (USDC has 6 decimals). Underpayment is a mismatch; the dust is not.
- **`is_test`**: a NervixPay delivery is always live (`is_test=false`). Only the local demo signer adds `"test": true`, so a demo link can never be paid by a real event and a real link never by a demo one.
- **Secret**: live mode uses `NERVIXPAY_WEBHOOK_SECRET`. A local demo or test run uses a random per-process secret (in a test run, the one the test generated), which the demo adapter signs with; the public demo has none and disables the route.
- **Signed body with no event or order id**: 400, audited (not in the table above).
- **Goods fallback**: a paid event whose link is not in `world_payment_links` goes, in live mode only, to the pre-M3 goods path (`createGoodsWebhook` in `routes/orders.mjs`); its rejection is now 422 instead of 200. Order and campaign subjects in the table answer 422 `unsupported_subject` until they are registered here.
- **Not built yet:** `ensureMerchant(owner=buyer_id, status='pending')` on a merchant grant needs `merchants.status` from 025 (M3/M4) and moves to M4; the grant itself is in place.

| Event / condition | Action (one transaction) | Status | Idempotency key |
|---|---|---|---|
| Missing, malformed, stale or wrong signature | Nothing | 401 | none |
| Webhook secret not configured | Nothing | 503 | none |
| Signed, unknown event type | Audit `ignored` | 200 `{ignored:true}` | `event_id` |
| `event_id` already in `payment_events` | Nothing | 200 `{duplicate:true}` | `event_id` PK |
| `payment.paid`, `payment_link_id` not in `world_payment_links` | Audit `unknown_link` | 422 | none |
| `payment.paid`, amount/currency/network/`is_test` differ from the link | Audit `mismatch`, no grant | 422 | none |
| `payment.paid`, membership order `pending` | Lock buyer's membership entitlements (`SELECT ... FOR UPDATE`); CAS `pending → paid`; insert one entitlement per plan grant with `starts_at = max(now, latest active ends_at)`, `ends_at = starts_at + period_days`; merchant grant runs `ensureMerchant(owner=buyer_id, status='pending')`; insert `payment_events`; audit | 200 | `event_id` PK; `entitlements.source_event_id` UNIQUE (suffixed per grant kind); order CAS |
| `payment.paid`, order already `paid` (new event id: double payment) | Insert `payment_events`; audit `double_payment` to the admin refund queue (`detail.refundQueue`); no second grant | 200 `{doublePayment:true, refundDue:true}` | order CAS |
| `payment.paid`, order `refunded` or `expired` (out of order, or paid after the server expired the checkout) | Insert `payment_events`; no grant; audit `ignore_late_paid` to the admin refund queue (`detail.refundQueue`), since the buyer's money was kept | 200 `{ignored:true, refundDue:true}` | order CAS |
| `payment.refunded`, order `paid`, refunds the granting transaction (`transactionId = paid_transaction_id`) | CAS `paid → refunded`; set `revoked_at` on that order's entitlements; audit | 200 | `event_id` PK |
| `payment.refunded`, order `paid`, any other transaction or none (a refunded double payment) | Insert `payment_events`; audit `refund_of_duplicate`; no revoke, the order stays `paid` | 200 `{ignored:true}` | `event_id` PK |
| `payment.refunded`, order `pending` (refund before paid) | CAS `pending → refunded`; a later paid event is ignored (row above) | 200 | `event_id` PK |
| `payment.expired` / `payment.failed`, order `pending` | CAS `pending → expired` | 200 | `event_id` PK |
| Database or other transient error | Roll back | 503 (NervixPay retries) | none |

Concurrent renewals are serialized by the per-buyer row lock, so two paid renewals chain (`starts_at` of the second is the `ends_at` of the first) instead of overlapping. As built, the lock is `SELECT ... FROM users WHERE id = buyer FOR UPDATE` (a lock on the buyer's entitlement rows locks nothing for a first purchase), taken by every write that changes a user's entitlements: the webhook, trials, public demo grants and cancel. **Fixed in M3:** the merged webhook answered 200 even on rejection, because `createRequestHandler` in `routes/dispatch.mjs` did not pass the handler's status through. A handler may now return `httpResponse(status, body)` (`routes/http.mjs`), and each row above has a test (`test/payments-webhook.test.mjs`, `test/memberships.integration.test.mjs`).

```mermaid
sequenceDiagram
  autonumber
  actor P as Player (browser)
  participant S as Game server
  participant D as Postgres
  participant N as NervixPay
  P->>S: POST /memberships/checkout {plan}
  S->>D: insert membership_orders (server price), world_payment_links
  S->>N: create payment link (server-only token)
  S-->>P: {checkoutUrl}
  P->>N: pays
  N->>S: payment.paid (signed)
  S->>S: verify signature, dedupe event_id
  S->>D: tx: lock buyer, CAS pending→paid, insert entitlement(s), ensureMerchant
  S-->>N: 200
  P->>S: GET /me/membership (poll)
  S-->>P: {status:active, endsAt}
  Note over P,N: Renewal = a new checkout while active or in grace
  N->>S: payment.paid (renewal order)
  S->>D: tx: lock buyer, starts_at = latest ends_at
  S-->>N: 200
  Note over S,N: Redelivery of the same event
  N->>S: payment.paid (same event_id)
  S-->>N: 200 {duplicate:true}
  Note over S,N: Refund
  N->>S: payment.refunded (signed, the granting transaction)
  S->>D: tx: CAS paid→refunded, set revoked_at
  S-->>N: 200
  N->>S: payment.refunded (a double payment's transaction)
  S->>D: record, audit refund_of_duplicate, no revoke
  S-->>N: 200
  Note over S,N: Out of order: refund arrives before paid
  N->>S: payment.refunded (order still pending)
  S->>D: CAS pending→refunded
  N->>S: payment.paid (late)
  S->>D: order is refunded: no grant, audit
  S-->>N: 200 {ignored:true}
  Note over S,N: Rejection (bad signature or mismatch)
  N->>S: forged or mismatched event
  S-->>N: 401 / 422, audit only
```

## 5. APIs

Conventions: identity only from `resolveUser`; every write audits; JSON-only writes (415 otherwise) with a same-origin `Origin`/`Sec-Fetch-Site` check when cookie-authenticated; a request body of at most 64 KiB (413 `payload_too_large`) that is a JSON object (400 `invalid_json` when it does not parse or is `null`, an array or a scalar; the HMAC-verified webhook is handed its raw bytes unparsed, and `POST /me/journal` judges its own body shape); a Host allow-list (421 `untrusted_host`) whenever the server hands out devCode; every write route is classified in `public-demo-policy.mjs`, and anything touching money, creator content or admin is `PUBLIC_DEMO_DISABLED` unless reviewed otherwise.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/memberships/plans` | public | Plans and server prices |
| GET | `/me/membership` | session | `{status, plan, endsAt, graceEndsAt, source}` display only; as built also `build`, `kinds`, `creator`, `cancelAtPeriodEnd`, `test` (the shown membership comes from demo or test rows; display only), `pendingOrder` |
| POST | `/memberships/checkout` | `browse` + verified email + completed profile; demo-disabled | Body `{plan}` (`planId` accepted). Creates the pending membership order (server price) and its `world_payment_links` row; returns `{order, checkout}` (a demo handle with an `.invalid` URL). One pending order per buyer: the same plan returns it, another is 409 until it expires (checkout TTL). Live mode: 403 `live_checkout_disabled` until the round trip |
| POST | `/memberships/trial` | `browse` + verified email; demo-disabled | Start the free first month once per kind (409 `trial_used`) |
| POST | `/memberships/cancel` | session; demo-disabled | End at the period end (`cancelled_at`), expire a pending order |
| POST | `/memberships/demo/pay` | session, buyer's own test order; test or loopback devCode run, this machine only; demo-disabled | Demo adapter: signs a paid event with the local secret and runs it through the webhook dispatcher |
| POST | `/memberships/demo` | public demo only, `NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1`, `browse` + verified; `PUBLIC_DEMO_LIMITED` | One demo membership per user (T24) |
| POST | `/webhooks/nervixpay` | HMAC over raw body | Single dispatcher; contract in 4.1 |
| GET | `/plots/available` | public | Free plots joined with manifest plots |
| POST / DELETE | `/plots/:plotId/hold` | `build`; demo-disabled | 48 h row-locked hold, then `allocateHouse` |
| POST | `/merchants` | `build` | Explicit merchant creation if the webhook did not create one (idempotent) |
| POST | `/admin/merchants/:id/verify` | admin | Existing; writes `merchant_verifications` |
| GET | `/me/passport` | signed in, the caller's own merchant (404 `not_merchant` without one); demo-disabled | The same owner view for the caller's merchant, so the client needs no merchant id (7A) |
| GET | `/merchants/:id/passport` | owner (any standing); demo-disabled | Passport, its parts, the website token and instructions, recent checks, the merchant's own listings with the server's offer verdict (7A) |
| POST | `/merchants/:id/passport/{nervixpay,website,offer,check}` | owner with `build`, not suspended (verification not required); demo-disabled; `nervixpay` and `check` rate-limited per merchant | Set a part (server-checked) or rerun all checks (7A) |
| GET / POST | `/admin/passports?status=`, `/admin/passports/:merchantId/{approve,reject}` | admin; demo-disabled | Queue (with the business name, the offer as listed and a `version`) and decision; the body sends the reviewed `version` back (`409 review_stale` if the passport changed); approve verifies the merchant (7A) |
| GET | `/houses/:id/design` | public (published) / owner (`?draft=1`) | Read design |
| PUT | `/houses/:id/design/draft` | `authorizeDraftEdit` | Save draft with `baseVersion` CAS (409 on stale); placements of market assets need a license |
| POST | `/houses/:id/design/publish`, `/restore/:version` | `authorizePublish` | Publish or restore one of the last 10 versions |
| POST | `/houses/:id/publish`, `/unpublish` | `authorizePublish`; demo-disabled | Open or close the shop |
| GET | `/houses/:id/report` | owner | Night Shift build report |
| GET | `/catalog/parts` | public | Placeable parts and facade skins |
| GET / PUT | `/me/avatar` | session | Accepts `{spec}`; legacy `{preset}` mapped |
| GET | `/avatars/:hash` | public, immutable cache | Resolve spec by hash |
| GET / POST | `/me/journal` | session; a signed-out GET is an empty journal, a signed-out POST is 401; `PUBLIC_DEMO_ALLOWED` | The traveller's journal (W4). GET: `{journal: {found: [{id, foundAt}], total}}` in found order. POST `{landmark}`: records one landmark of `shared/contracts/landmarks.json` for the session user and answers `{entry: {id, foundAt}, created}`; a repeat answers the same entry with `created: false` and writes nothing; 400 `unknown_landmark`, `invalid_journal` or `journal_full`; 429 `cap_reached` past the per-client budget. A keepsake with no reward: the server does not check where the player stood (T29) |
| POST | `/listings/:listingId/assets` | `authorizeDraftEdit` on owning house; demo-disabled | Raw-body photo upload (8 MB cap) into quarantine; keeps the Origin check |
| GET | `/assets/:id` | owner | Status and reject reason |
| POST | `/admin/assets/:id/{approve,reject,takedown}` | admin | Moderation |
| GET | `/world/houses`, `/world/houses/:slug` | public | Directory and deep link `/h/:slug` |
| GET | `/world/release` | public, 60 s cache | Current build manifest |
| POST | `/admin/world/rollback` | admin | Swap `world_release` pointer back |
| GET | `/world/gazette`, `/world/search?q=`, `/world/discover` | public | Gazette, search, footfall ranking |
| GET | `/market` | public (no session, no level), GET only, per-client rate limit like the other public GETs; served from a 4-hour in-memory cache | Market Corner (W7): fear and greed, global market and three coin prices, plus the latest SemeOS trading tips with their own time, record and disclaimer. Text is sanitised and length-capped by the server; a failed refresh serves the last good value with `stale: true` |
| GET | `/apps/templates` | public | First-party Counter App templates |
| POST | `/apps`, `/apps/:id/versions`, `/apps/:id/versions/:v/submit` | verified merchant + membership; demo-disabled | Counter App manifests |
| POST | `/admin/apps/:id/versions/:v/{approve,reject,revoke}`, `/admin/apps/:id/suspend` | admin | Review and kill switch |
| PUT | `/houses/:id/apps/:anchorId` | `authorizePublish` | Install/pin an approved version; owner config and `storage.shop` writes |
| GET | `/world/apps/:propertyId` | public | Published installs and `storage.shop` (read-only) |
| POST | `/apps/:installId/actions/:action` | session | Visitor action on a Counter App widget (e.g. request a booking); the server applies the declared rule |
| POST | `/houses/:id/apps/:installId/confirm` | house owner | Owner confirms a stamp, booking or redemption (`owner_confirm` cause) |
| POST | `/campaigns` | verified owner (`requireMerchantOwner`) | Fixed in M1 |
| POST | `/campaigns/:id/{pause,cancel}` | ownership only (`requireOwnershipOnly`): stopping an ad never needs good standing | Fixed in M1 |
| POST | `/campaigns/:id/pay` | 403 until M3 | Paid only via webhook dispatcher |
| | `/market/*` | | Section 7B |
| POST | `/shops/:id/follow`, `/houses/:id/guestbook`, `/houses/:id/rating`, `/houses/:id/events` | session / owner | Social, M11 |

## 6. Client modules (`app/src`)

**Character creator** (`features/characterCreator/`: `CharacterCreator.tsx`, `model.ts` pure reducer)
- Floating "Make your character" card for every visitor; 6 starter looks (today's presets as AvatarSpecs).
- Tabs: Body (2 builds x 3 heights), Colours (curated palette contract, no free hex), Outfit (K1 part toggles, accessories).
- Guest draft in memory plus `localStorage` (try/catch); saved with `PUT /me/avatar {spec}` on sign-in. The server validates the spec; the client draft is never trusted.
- `world3d/k1Dress.ts` gains `dressFromSpec`; `world/remoteCrowd.ts` carries `specHash`. Replaces `ui/AvatarPicker.tsx` through the registry.

**House editor: Deed wizard, Passport and Build Mode**
- `features/membershipPanel.tsx`, `net/api/membership.ts`: plans, state, opens the server checkout URL; never reuses `payDemo`. **As built (M3):** `ui/MembershipPanel.tsx` (a labelled dialog from the Menu: focus moves in, Esc closes and returns focus to the Membership button; never opens by itself) with its pure rules in `ui/membershipModel.ts`. It lists the plans and prices from `GET /memberships/plans`, shows the status from `GET /me/membership` (active, first month free, grace, lapsed, revoked, plus a Test badge), and has Choose, Pay next month and Cancel. Choose starts the plan's free first month (`POST /memberships/trial`); when the server answers `trial_used`, or the plan has none, it checks out (`POST /memberships/checkout`, the body names the plan id only) and, in a local or test run, settles through the server's demo adapter (`POST /memberships/demo/pay`), then re-reads `/me/membership`. There is no live checkout URL yet (live checkout answers `403 live_checkout_disabled`), so the panel shows that refusal. After a change that grants build it reads `/me` and calls the existing `POST /merchants/provision`; a new account has no verified merchant until M4, so it reports `not_merchant` rather than opening a house.
- `features/deedWizard/`: plan, plot picker, five setup steps writing to the draft design, then the Business Passport checklist (NervixPay account, website proof instructions with the token, first offer).
- `features/buildMode/`: `buildModel.ts` (pure reducer with immutable undo/redo), `snapPoints.ts`, `BuildOverlay.tsx`, `budget.ts`, preview-as-visitor, publish, restore. Licensed market assets appear in the palette drawer.
- `world/houseDesign.ts`: strict parser mirroring `shared/contracts/house-design.schema.json`.
- `scene/InteriorRoom.tsx` and `world3d/MerchantHouse.tsx` read the stored design; construction scaffold for `stage:'construction'`.

**Product displays** (`world3d/ProductDisplays.tsx`): per-listing GLB from the current release, lazy load with an LRU cache (at most 8 unique product GLBs per room), instanced category mesh as fallback; approved photos as card textures before M8.

**Release loader** (`world/release.ts`): fetches `/world/release`, verifies sha256 with SubtleCrypto, refuses mismatches, falls back to bundled kits.

**Counter App host** (`features/appHost/CounterApp.tsx`): renders declared widgets (`menu`, `booking`, `loyalty`, `quiz`, `poll`, `faq`, `gallery`) natively from the manifest. It displays server state and sends visitor actions; it never computes a counter or a reward. `cart.propose` opens the host `ui/CheckoutPanel.tsx` with the server price.

**Discovery and social** (`features/discovery/`): `DirectoryBoard.tsx`, `Wayfinder.tsx`, `deepLink.ts` (`/h/:slug`), `features/gazette.tsx`, `features/buildReport.tsx`.

## 7. Creator apps: what the server decides

Counter Apps (M9) are the only app tier in scope. Booth Apps (sandboxed creator code, SDK, CLI) are Later (Appendix A); the rules below bind them too when they land.

### 7.1 Authority rules

1. **Visitor tokens read `storage.shop`; they never write it.** `storage.shop` holds the owner's content (menu text, opening hours, FAQ). It is written only by the house owner through `PUT /houses/:id/apps/:anchorId` (cookie session, `authorizePublish`).
2. **Anything redeemable is a server-enforced Counter App rule.** Stamps, bookings, rewards, quiz prizes and coupons live in `app_counters`, changed only by `app_counter_events` with a server-side cause: `order_paid` (from the webhook dispatcher), `owner_confirm` (the house owner, in person or in the panel) or `reward_redeemed`. Each cause is unique per counter, so a replay changes nothing. The manifest declares the rule; the server runs it.
3. **`storage.visitor` and agent-tool output are untrusted data.** They may hold display state (a draft quiz answer, a theme choice). They can never redeem anything, change a counter, mint a discount, create an order or trigger checkout. The shopkeeper assistant treats tool output as quoted text, and any purchase still goes through `cart.propose`, which opens the host confirm panel with server prices.
4. **Apps propose, the host disposes.** An app gets only `{status:'confirmed'|'cancelled'}` back from `cart.propose`.

### 7.2 Capabilities (scopes v1)

| Scope | Grants | Writes? |
|---|---|---|
| `house.read` | Public profile, theme, accent of this house | no |
| `catalog.read` | This merchant's active published listings | no |
| `cart.propose` | Host confirm UI, server pricing; returns status only | no |
| `storage.shop` | Per-install owner content, 256 KB | **owner only**; visitors read |
| `storage.visitor` | Per-pseudonym display state, 16 KB; untrusted | yes, but never redeemable |
| `counter.read` | The visitor's own counters for this install (e.g. stamps 5/8) | no; changes only via server causes |
| `visitor.pseudonym` | `HMAC(APP_PSEUDONYM_SECRET, appId|userId)`; display name only if `/me/privacy` allows | no |
| `presence.count` | Aggregate room count | no |
| `scene.intent` | Highlight slot, open product card, NPC emote, toast | no |

Permanently out of scope: arbitrary fetch, raw user ids, emails, sessions, payment URLs, other merchants' data, DEV hooks. A new scope needs a security review, a schema bump and a new hostile-app test.

### 7.3 Manifest format (`nervix-app.json`)

The loyalty example is a Counter App with a declared, server-run rule. Stamps are earned per paid order or confirmed by the owner, never set by the client.

```json
{
  "schema": 1,
  "id": "loyalty-stamps",
  "name": "Loyalty Stamps",
  "semver": "1.2.0",
  "tier": "counter",
  "anchors": ["counter_screen", "panel"],
  "scopes": ["house.read", "counter.read", "visitor.pseudonym", "scene.intent"],
  "widgets": [
    {
      "kind": "loyalty",
      "counter": "stamps",
      "earn": [
        { "cause": "order_paid", "per": "order", "minOrderMinor": 500 },
        { "cause": "owner_confirm", "max_per_day": 1 }
      ],
      "reward": { "after": { "config": "stampsForReward" }, "text": { "config": "rewardText" }, "redeem": "owner_confirm", "resets": true }
    }
  ],
  "configSchema": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "stampsForReward": { "type": "integer", "minimum": 3, "maximum": 20 },
      "rewardText": { "type": "string", "maxLength": 80 }
    },
    "required": ["stampsForReward", "rewardText"]
  },
  "license": "nervix-standard"
}
```

The server validates `widgets[].earn` and `reward` against a closed list of causes and limits in `app-manifest.schema.json`; an unknown cause or a client-side cause is rejected at submit.

### 7.4 Review, publishing and quotas
- Server checks: manifest schema, widget kinds, rule causes, scopes and anchors valid. `new` creators get manual review.
- Approved versions are installed and pinned per anchor; rollback re-pins the previous version; `revoke` or `suspend` unmounts everywhere within one request.
- Quotas: 5 apps per merchant, 20 versions per app per day; 256 KB shop KV per install; 16 KB per visitor; visitor actions 5/s per visitor per install (in-memory limiter); `cart.propose` 10 per visitor per hour per install.

## 7A. Business Passport (M14-lite)

A house opens (publish) only with an `approved` passport. Three parts, each checked by the server; the merchant can assert none of them.

1. **NervixPay account.** The merchant links a NervixPay merchant id; the server confirms it through the NervixPay API with the server token (merchant lookup, as the `nervixpay_get_merchant` tool does; the HTTP endpoint is confirmed in M3 test mode). One NervixPay account per merchant.
2. **Website proof.** The server issues a random token. The merchant proves control of `https://<their-domain>` by either a DNS TXT record `nervix-verify=<token>` at `_nervix.<their-domain>`, or `<meta name="nervix-verify" content="<token>">` on the homepage. The homepage fetch is SSRF-guarded: https only, resolved address must be public (no loopback, private, link-local or metadata ranges, checked after DNS resolution and again on connect), no cross-origin redirects, 5 s timeout, 256 KB cap, no cookies.
3. **One real offer.** At least one active listing with a server price above zero and an approved photo (M7) or description.

**Who decides:** the server computes `ready` when all three checks pass; an admin approves or rejects (with a reason) from the queue, and approval also sets `merchants.status='verified'`. Suspension or a failed re-check (nightly, website and NervixPay link) moves it to `revoked` and closes the house on the next job run.

**Schema (`026_business_passport.sql`)**: `business_passports(merchant_id text pk, owner_id text not null, nervixpay_merchant_id text unique, nervixpay_checked_at timestamptz, website_origin text, website_token text not null, website_method text check in ('dns_txt','meta_tag'), website_verified_at timestamptz, offer_listing_id text, status text not null default 'incomplete' check in ('incomplete','ready','approved','rejected','revoked'), decided_by text, decided_at timestamptz, reject_reason text, foreign key (merchant_id, owner_id) references merchants (id, owner_id))`; `passport_checks(id pk, merchant_id, kind check in ('nervixpay','website','offer'), result, detail jsonb, at)`.

**Routes** (all demo-disabled): `GET /merchants/:id/passport` (owner); `POST /merchants/:id/passport/nervixpay {nervixpayMerchantId}` (owner, `build`); `POST /merchants/:id/passport/website {origin}` returns the token and instructions; `POST /merchants/:id/passport/check` reruns all checks (rate-limited); `GET /admin/passports?status=ready`; `POST /admin/passports/:merchantId/{approve,reject}` (admin).

**Acceptance**: unit: publish 403 without an approved passport; a forged `status` in any body is ignored; DNS TXT and meta tag each verify, a wrong token fails; the fetch refuses `127.0.0.1`, `10.0.0.0/8`, `169.254.169.254`, a DNS name resolving to a private address, and a redirect to another origin; a zero-price listing does not count as an offer; a second merchant cannot reuse a NervixPay id; only an admin moves `ready → approved`. E2E: merchant completes the checklist against a local fixture site, admin approves, the house publishes, a second context enters it.

**As built (M14-lite server, branch `feat/m14-passport`):**
- **Migration `026_business_passport.sql`** is the DDL above plus `offer_checked_at` (the offer part's verdict), `last_checked_at` (drives the re-check), `created_at`/`updated_at`, a token format check (32-64 hex), and consistency checks (a verified website has an origin and a method; `approved` has a decider; `rejected` has a decider and a reason). The FK cascades with the merchant. 026 lands before 025: see the migrations README.
- **State machine** (`server/src/passport.mjs`, pure): `incomplete → ready` when all three parts pass; `ready → approved | rejected` only by an admin (`approvePatch` needs every part confirmed); `approved → revoked` when a re-check fails a part, the owner changes any part input (another NervixPay id, website origin or offer listing, even one that passes: approval was for those inputs) or the merchant is suspended; `revoked → ready` (back in the queue, never straight to approved); `rejected → ready` only through the owner's own `POST .../check` with every part passing (`NERVIX_PASSPORT_ALLOW_RESUBMIT`, default on) **and** a part input changed since the rejection or `NERVIX_PASSPORT_RESUBMIT_COOLDOWN_HOURS` (default 24) passed; otherwise `409 unchanged_since_rejection` before any network check (`rejected_version` stores the rejected inputs' version). Leaving rejected clears the old decision. Every move into `revoked` records `revoke_cause` (`owner_edit`, `check_failed`, `offer_withdrawn`, `suspension`), shown to the owner and admin. Patches carry only whitelisted columns: a `status`, verdict or decider in a body is never read.
- **Parts.** NervixPay: `server/src/passport-nervixpay.mjs`. Outside live payments (tests, devCode, public demo) a deterministic demo adapter (ids starting `demo_` exist); with live payments the lookup fails closed unless `NERVIX_PASSPORT_NERVIXPAY_LOOKUP=live`, which calls `GET <NERVIXPAY_BASE_URL>/api/v1/merchants/<id>` with the server token (path **assumed**, to be confirmed in the test-mode round trip). An unconfirmed id is not stored. The id is unique only among **approved** passports (a partial unique index): the lookup proves existence, not control (T27), so an unapproved claim never locks the real owner out; linking an id an approved passport holds, or approving a second passport with it, is `409 nervixpay_in_use`, and revoking releases it. The queue shows `nervixpayClaims`, how many other passports name the same id. Website: `POST .../website` normalises the origin (`passport-address.mjs` `normalizeOrigin`: https, a public DNS name, no IP literal, port, credentials, path or local suffix) and issues a new random 32-hex token whenever the origin changes (the old proof stops counting); the check tries DNS TXT first, then the homepage meta tag, which counts only as a real `<meta>` element in the head (comments, script, style, title, textarea, template and similar raw-text content are dropped and matching stops at `</head>` or `<body>`, so a token echoed in page text proves nothing). Offer: `POST .../offer {listingId}` (added to the route list: the merchant names the listing) accepts only a listing of this merchant's own catalogue (`builders.merchant_id` and its owner), active, `price_minor > 0` with a currency, and with a description (`NERVIX_PASSPORT_OFFER_NEEDS_DESCRIPTION`, default on, until M7 photos); another merchant's listing is `422 offer_not_eligible` `not_found`. Editing the offer listing so it no longer qualifies (`PATCH /builders/:id/offerings/:offeringId`: inactive, free, no description) fails the offer part in the same request (approved → revoked, cause `offer_withdrawn`; ready → incomplete).
- **SSRF guard** (`server/src/passport-fetch.mjs`, T21): each hop resolves the name once and refuses unless **every** answer is public (`isPublicAddress`: IPv4 private, loopback, CGNAT, link-local and metadata, special and multicast ranges; IPv6 only inside 2000::/3 minus Teredo/ORCHID, documentation and 6to4; IPv4-mapped and IPv4-compatible forms judged as IPv4 or refused); the connection is pinned to that checked address (the https transport's `lookup` returns it, SNI and certificate use the name) and the socket's remote address is checked again after connect; redirects only within the same origin, at most 3, each hop re-resolved; one 5 s deadline over DNS, connect, headers and body; the body is read up to 256 KB and dropped beyond; identity encoding, no cookies, generic user agent. The resolver, TXT resolver and transport are injectable (`ctx.passport.website`), so no test touches DNS or the internet.
- **Routes** (`server/src/routes/passport.mjs`): `GET /merchants/:merchantId/passport` (owner, any standing: `authorizePassportRead`), `POST /merchants/:merchantId/passport/{nervixpay,website,offer,check}` (owner with `build`, not suspended, verification **not** required: `authorizePassportEdit`), `GET /admin/passports?status=` (default `ready`; each row adds `merchantName`, the offer as listed with the server's verdict now, `nervixpayClaims` and `version`, a sha256 of the part inputs), `POST /admin/passports/:merchantId/{approve,reject}` (`requireAdmin`; the body sends back the `version` the admin reviewed, `400 version_required` without it and `409 review_stale` under the row lock if any input changed, so a swap before or during the decision is never approved; reject needs a plain-text reason, 1-500 characters; approving a suspended merchant is refused). Approval sets `merchants.verified_at` in the same transaction when the merchant was unverified and records `verified_by_passport`; any move out of `approved` clears exactly that verification in the same transaction (a merchant verified another way before keeps it). 025's `merchants.status` does not exist yet. Every write runs in one transaction that locks the passport row (`savePassport`); network checks run before it, and verdicts whose inputs changed meanwhile are refused (`409 passport_changed`). Owner `check` and `nervixpay` are budgeted per merchant (3, then one per `NERVIX_PASSPORT_CHECK_INTERVAL_SECONDS`, default 60). All nine routes are disabled on the public demo (writes in `PUBLIC_DEMO_DISABLED`, the three reads in the new `PUBLIC_DEMO_DISABLED_READS`). `GET /me/passport` (added for the client) finds the caller's own merchant the way provisioning does (the one its house is bound to, else a verified one, else the first) and returns the owner view. Every owner response is `{ merchantId, passport, checks, offers }`: `offers` lists the merchant's own active listings, each with the server's offer verdict (`eligible`, `reason`); `POST .../offer` checks it again.
- **Revocation.** Revoking unverifies a merchant the approval verified, so products, orders, the public listing and house edits stop with it. `POST /admin/merchants/:id/suspend` revokes an approved or queued passport (reinstating restores neither the passport nor the verification). `recheckDuePassports` (`server/src/passport-checks.mjs`, run by `node server/scripts/passport-recheck.mjs`) re-checks approved passports older than `NERVIX_PASSPORT_RECHECK_HOURS` (default 24) and revokes on any failed part; no scheduler is installed yet (M4-rest). Since M4, revoking also closes the merchant's open house (`closeMerchantHouses`).
- **Publish guard.** `authorizePublish` (`house-authority.mjs`) = `authorizeHouseEdit` (build, owner, verified, not suspended, house bound to the merchant) + an active or trial merchant membership (`resolveMembership(...).build`; grace never counts) + this merchant's `approved` passport + its offer listing qualifying **now** (`requirePublish` reads the listing row on every call, so a listing changed or removed outside the routes still denies `passport_required`). `requirePublish` (`routes/guards.mjs`) loads all of it from trusted records. **No route opens a house today**: provisioning (`POST /merchants/provision`, `POST /businesses`) creates an unpublished house and only seeds set `published=true`, so the guard is not wired into provisioning (that would block a member from getting the draft house M4's deed flow needs). M4's `POST /houses/:id/publish` and design publish must call `requirePublish`.
- **Client** (`app/src/net/api/passport.ts`, `app/src/ui/passportModel.ts`, `PassportPanel.tsx`, `PassportQueue.tsx`, `features/passportPanel.tsx`): a "Business passport" menu panel (a labelled dialog: focus moves in, Esc closes) with the three steps, each showing the server's state (to do, done, failed with the check's reason): the NervixPay id, the website origin with its token and the DNS TXT and meta-tag instructions and a Check button, and the first offer chosen from the merchant's own listings (ineligible ones disabled with the server's reason). The overall status reads Incomplete, Ready · waiting for approval, Approved, Rejected (with the reason) or Revoked. Admins get a "Passport queue" panel: the ready list (no token), Approve, or Reject with a reason. The client sends one part input or a reason only; its parsers throw on any shape they do not know (an unknown status, a rejected passport without its reason, another merchant's passport) instead of repairing it.
- **E2E** (`app/e2e/passport.spec.ts`): a fixture merchant member walks the three steps through the panel, a check fails before the TXT record exists and passes after, the passport reaches ready, the admin approves in the queue and the owner's panel shows Approved; a second merchant is rejected with a reason and sees it. The admin signs in through the menu's email sign-in (the client learns the admin role only from that verified sign-in, as for the existing admin panel; the server checks it on every call). The test server reads a test-only DNS zone file (`NERVIX_PASSPORT_TEST_ZONE`, honoured only with `NODE_ENV=test` and never on the public demo; `server/src/passport-test-zone.mjs`): TXT records come from the file, the homepage lookup always fails and nothing reaches the network. The publish step of the plan's E2E waits for M4's publish route. Screenshots: `docs/evidence/m14/`.
- **Tests:** `test/passport.test.mjs` (transitions), `passport-address.test.mjs`, `passport-fetch.test.mjs` (127.0.0.1, ::1, ::ffff:127.0.0.1, 169.254.169.254, 10/8 and more, mixed answers, a rebinding resolver that answers public then private, a same-origin redirect re-checked, cross-origin, scheme and private-host redirects, connect mismatch, a huge body, a slow body and slow headers, DNS TXT and meta tag token mismatch, the real https transport pinned against a local TLS server), `passport-nervixpay.test.mjs`, `passport-config.test.mjs`, `passport-authority.test.mjs`, `passport-public-demo.test.mjs` and `passport.integration.test.mjs` (Postgres, in-process API: the full flow, forged fields, another merchant's and a free listing, NervixPay reuse, non-owner and non-admin calls, reject and resubmit, re-check revoke, suspension revoke, rate limit, publish needing passport, membership and verification).
- **Client (review fixes):** the website proof shows the TXT record as labelled fields (Type, Host / Name as most providers want it, Value) with Copy buttons, where to add it, the provider Host/Name trap and the DNS delay, and where the meta tag goes; an edit of an approved passport asks for confirmation first; the revoked status names its cause; the queue shows the business name, the offer as listed, a site link (`noopener noreferrer`) and other claims on the NervixPay id, sends the version back and reloads on `review_stale`; a player with no merchant record or build access is pointed to Membership instead of a dead Retry. The E2E walks `usr_passport` (E2E-only fixture `server/seed/fixtures/passport-e2e.mjs`: build access from a membership trial row, an unverified merchant, an unpublished house): a verified-only route refuses before approval and works after.
- **Not built yet:** a scheduler for the re-check (the offer is re-validated on edit and at publish, but a removed website proof or a lost NervixPay account is noticed only when `passport-recheck.mjs` runs: install a scheduler before any deploy that relies on passports; M4-rest), proof that the merchant *controls* the NervixPay account (existence only; T27), multiple websites and KYC (full M14).

**Milestone**: M14-lite ships with M4 (it is part of opening a house). Full M14 (NervixPay KYC as the default verifier, multiple websites, periodic re-proof policy) is Later.

## 7B. Creator Asset Market (M12)

Creators (active `creator_membership`) list **recipe** assets; merchants buy them and place them inside their houses. No uploaded geometry: an asset is a schema-validated recipe over K4 catalogue parts, curated palettes and procedural texture parameters, and the Night Shift bakes it like any house.

- **Kinds**: furniture set, decor bundle, facade skin, interior preset.
- **Listing**: creator creates an asset and versions (`recipe` validated by `asset-recipe.mjs`: known part ids, palette slots, budgets, no URLs or free text beyond a capped title/description), sets a price within server bounds (configurable, e.g. $0.99-$49.99), submits.
- **Review**: automatic checks (schema, triangle and texture budgets after a trial bake, provenance) then manual admin review for every creator at first.
- **Buying**: `POST /market/assets/:id/purchase` by a verified merchant with an active merchant membership; server price from the listing; NervixPay link registered in `world_payment_links` (`subject_kind='asset_purchase'`, added by this migration); a license is granted only by the signed webhook, same contract as 4.1.
- **Placing**: Build Mode shows licensed assets; `PUT /houses/:id/design/draft` and publish reject any placement without an unrevoked license for that merchant.
- **Payouts via NervixPay**: each paid purchase writes a creator earnings row (price minus a configurable platform fee). Earnings become payable after the refund window (default 14 days) and are paid by NervixPay payout in a batch; a refund before payout reverses the row and revokes the license. Payout mechanics depend on NervixPay payout support (open decision 7).
- **Takedown**: admin takedown hides the listing and makes the Night Shift fall back (`kept_previous` or a neutral part) for houses using it; existing licenses are kept for restore unless the takedown is for infringement.

**Schema (`033_creator_assets.sql`)**: `market_assets(id pk, creator_id text references users, slug unique, kind check in ('furniture_set','decor_bundle','facade_skin','interior_preset'), status check in ('draft','listed','taken_down'), created_at)`; `market_asset_versions(id pk, asset_id, semver, recipe jsonb, recipe_hash, review_status check in ('draft','submitted','checks_passed','approved','rejected','revoked'), checks jsonb, reviewer_id, unique(asset_id, semver))`; `market_listings(asset_id pk, price_minor int check (price_minor > 0), currency, active)`; `asset_purchases(id pk, buyer_id, merchant_id, owner_id, asset_version_id, price_minor, fee_minor, state check in ('pending','paid','refunded','expired'), created_at, foreign key (merchant_id, owner_id) references merchants (id, owner_id))`; `asset_licenses(id pk, asset_id, merchant_id, purchase_id unique, granted_at, revoked_at, unique(asset_id, merchant_id))`; `creator_earnings(purchase_id pk, creator_id, amount_minor, payable_at, payout_id)`; `creator_payouts(id pk, creator_id, amount_minor, state check in ('pending','sent','failed'), nervixpay_ref, created_at)`; `world_payment_links.subject_kind` CHECK extended with `'asset_purchase'`.

**Routes** (all demo-disabled except reads): `GET /market/assets`, `GET /market/assets/:id` (public, approved only); `POST /market/assets`, `/market/assets/:id/versions`, `/market/assets/:id/versions/:v/submit`, `PUT /market/assets/:id/listing` (creator owns the asset, active creator membership); `POST /market/assets/:id/purchase` (verified merchant + merchant membership); `GET /me/licenses` (merchant owner); `GET /me/earnings` (creator); `POST /admin/market/assets/:id/versions/:v/{approve,reject}`, `/admin/market/assets/:id/takedown`, `POST /admin/payouts/run` (admin).

**Authority**: the server sets every price, grants licenses only from the webhook, checks licenses on every design save and publish, and computes earnings; a creator cannot approve their own version, and a client cannot name a price, fee, license or payout.

**Acceptance**: unit: recipe with an unknown part, URL or over-budget triangle count rejected; purchase price ignores the client; license only after the signed paid event, none on mismatch or duplicate; placement without a license 403 on draft save and publish; refund before payout revokes the license and the earnings row; payout batch includes only rows past `payable_at`; creator without membership cannot list. E2E (demo adapter): creator lists an asset, admin approves, merchant buys, places and publishes, a visitor sees the baked asset after the Night Shift run.

**Milestone**: M12, after M6 (catalogue parts, Build Mode), M8 (Night Shift) and M3 (payments).

## 8. Asset pipeline and the nightly self-improving world job

### 8.1 Inputs
- **Product template kit**: K3 category meshes plus card templates, ≤ 3k triangles and one 512² texture per card, ≤ 12k triangles and ≤ 2 materials per model.
- **Merchant photos**: quarantine, isolated worker (magic bytes for JPEG/PNG/WebP only, pixel-count cap, re-encode with sharp, EXIF/GPS stripped, longest side ≤ 2048), then `pending_review` and admin approval. Merchant GLB upload is not planned; creators contribute recipes (7B).
- **Building textures**: procedural numpy textures seeded from `property_id`, and Poly Haven CC0 textures from a pinned, hash-verified local mirror (`pipeline/nightshift/cc0-lock.json`).
- **Parts**: K4 catalogue (`blender/scripts/k4_*.py`) and approved creator recipes.

### 8.2 Night Shift stages (`pipeline/nightshift/run.mjs`, launchd 03:30)
1. **Preflight**: local disk guard (offload to the second machine if it holds), single-run lock, timeout, sha256 of `blender/scenes/nervix_city_district_01.blend` recorded (the same before/after guard as `main` in `arrival_bake.py`), script allowlist (`ns_*.py`, `k2_*`, `k3_*`, `k4_*`, validators; refuses `edit_building.py`, `build_district.py` and any script calling `save_as_mainfile` on the district path).
2. **Snapshot**: `nervix_pipeline` role reads `v_ns_*` views only (published or construction-stage houses, approved assets and recipes; no emails, users or payments). Unchanged properties reuse yesterday's outputs.
3. **Sanitize**: approved photos re-decoded by Pillow (`python3 -I`, temp dir, no network) to 1024 px sRGB PNG.
4. **Generate** (`blender -b --factory-startup` per job, JSON job spec, ids validated `^[a-z0-9_-]{1,64}$`, merchant strings never become Python identifiers): product cards, facade skins, house bakes from the design recipe, creator asset bakes.
5. **Checks**: glTF-Validator zero errors; budgets from `shared/contracts/asset-budgets.json`; slot fit; bounding box within plot; size caps; SSIM against the template; provenance; district `.blend` sha unchanged; Playwright GPU smoke.
6. **Publish or keep yesterday's**: per-item `kept_previous`; any global failure leaves `world_release` unchanged; otherwise one transaction swaps the pointer. Last 7 builds kept.
7. **Report**: `var/nightshift/<date>/report.html`, an `audit_events` row, per-merchant build reports, the Gazette, and an alert after 2 consecutive failed nights.

### 8.3 Paid generation
Absent from the nightly code path. `pipeline/manual/` only, run from an interactive TTY with `--initiated-by=<operator> --budget=<n>`; such builds set `paid_generation=true, approved_by`.

## 9. Security and trust

| # | Threat | Asset at risk | Mitigation | Test that proves it |
|---|---|---|---|---|
| T1 | Unauthenticated campaign writes, self-asserted `verified:true` | Ads, money | M1: create needs `requireMerchantOwner`; pause/cancel need ownership only; server price; pay only via webhook | Unit: non-owner 403, `{verified:true}` 403 |
| T1b | Buyer marks their own order paid through the demo payment route (C1) | Orders, money | Demo order events, fulfil and refund run only in a test run or a loopback devCode run (the public demo disables them); `startupRefusal` refuses a non-loopback `HOST` without live payments; memberships live in `membership_orders`, unreachable from goods routes | Unit: startup refuses; demo event route refused on a non-loopback config; integration (M3): `/orders/:id/{events,fulfil,refund}` on a membership order id is `not_found` |
| T2 | Merchant A's agent config leaks to all houses | Agent behaviour | M1: per-merchant `agent_config`, frozen default | Unit: A's PATCH leaves B on default |
| T3 | User-row spoofing via `POST /session body.userId` | Identity | M1: refused outside test | Unit: no row created |
| T4 | Account takeover via devCode on an internet-facing host | Accounts | M1: `startupRefusal` refuses a non-demo, non-loopback `HOST` without an email provider (test runs included) | Unit: startup throws |
| T4a | Sign-in code guessing (H1) | Accounts, including admins | Auth limiters in every mode (not only the public demo); a code is burned after 5 wrong tries | Unit: 6th wrong try fails even with the right code; limits apply outside demo |
| T4b | DNS rebinding: a hostile page whose name resolves to `127.0.0.1` reaches a devCode API as same-origin | Accounts on a dev machine | When the server hands out devCode, `trustedHosts` limits the served Host names and `hostRefusal` answers `421 untrusted_host` for any other, on HTTP requests and on presence WebSocket upgrades (`verifyClient` in `presence.mjs`) | Unit: foreign Host 421; loopback Host served |
| T5 | CSRF through form or GET writes | Session actions | M1: JSON-only writes (415), same-origin check for cookie writes; SameSite=Lax kept | Unit: form-encoded POST 415, foreign Origin 403 |
| T6 | Forged or replayed webhook, underpayment, wrong subject, out-of-order delivery | Membership, orders, licenses | HMAC + 300 s window, `payment_events` dedupe, resolve only via `world_payment_links`, amount/currency/network/is_test check, CAS, per-buyer lock, non-2xx on every rejection (fixed in M3) | `test/payments-webhook.test.mjs` (pre-transaction rows, status codes) and `test/memberships.integration.test.mjs` (one test per row of the 4.1 table on Postgres, five parallel redeliveries grant once) |
| T7 | Payment treated as edit authority | Other merchants' houses | `authorizePublish` needs verified merchant + owner match + active merchant membership + approved passport (M14-lite; no publish route exists until M4) | Unit (`passport-authority.test.mjs`): payment without verification or passport cannot publish; integration (`passport.integration.test.mjs`): `requirePublish` refuses until the admin approves; route-to-authorizer map test with M4's publish route |
| T8 | Demo entitlements honoured in live mode | Revenue | `source='demo'` and `is_test` rows ignored when `NERVIXPAY_MODE=live` (`ignoresTestRows`); renewals chain only over rows with the same test flag | Unit (`membership.test.mjs`, `entitlement.test.mjs`); integration: a server with `NERVIXPAY_MODE=live` gives a demo-paid user `browse` |
| T9 | Public demo exposes money, creator or admin routes | Demo integrity | `PUBLIC_DEMO_DISABLED` by default for those; test that every write route is classified | Unit: unclassified route fails test |
| T10 | Client-decided value: visitor sets stamps, rewards or bookings | Merchant money, trust | Counters change only through server causes; `storage.shop` read-only to visitors; `storage.visitor` and agent output never redeem | Unit: visitor write to `storage.shop` 403; counter unchanged by any client call; replayed cause changes nothing |
| T11 | App or agent fakes a checkout or auto-confirms | Buyer money | Purchase UI drawn by host only; server prices; app gets status only; agent tools cannot start checkout | E2E: `cart.propose` + auto-confirm attempt fails |
| T12 | Cross-app tracking of players | Privacy | Per-app HMAC pseudonym | Unit: pseudonyms differ per app |
| T13 | Malicious image exploits decoders | Server, Blender host | Quarantine, isolated worker, re-encode, Pillow re-encode before Blender | Unit: polyglot, bomb, mismatched magic rejected |
| T14 | Offensive or infringing photos or creator assets | Brand, legal | Manual approval queue, takedown with immediate rebuild | E2E: rejected asset never served |
| T15 | Wrong merchant's photo on a house | Trust | Snapshot keyed by `property_id`; provenance check | Unit: cross-merchant texture fails provenance |
| T16 | Night Shift saves the district `.blend` | Source scene | Allowlist + sha before/after | Unit: allowlist refuses `edit_building.py`, sha unchanged |
| T17 | Bad nightly build breaks the city | Availability | Per-item `kept_previous`, global gate, atomic pointer, client hash check | E2E: injected failure keeps yesterday's |
| T18 | Paid generation runs unattended | Money | Not in nightly path; TTY + `--initiated-by` + budget | Unit: rejected without TTY |
| T19 | Secrets leak | Everything | Server/launchd env only; `FORBIDDEN_ENV` in `public-demo.mjs` (incl. `NERVIXPAY_BASE_URL`); logs carry event id and code only | Unit: public demo refuses with forbidden env set |
| T20 | Performance DoS from user content | Frame rate | Server budgets per design, lazy load, frame-time E2E gates | E2E perf probe with N houses |
| T21 | SSRF through passport website checks | Internal network | Origin normalised to https + public DNS name (no IP literal, port, credentials, path or local suffix); every resolved address must be public (IPv4, IPv6 and IPv4-mapped), the connection is pinned to the checked address and the socket address checked again after connect; same-origin redirects only (max 3, each re-resolved); 5 s total deadline; 256 KB body cap; identity encoding, no cookies; every passport route off on the public demo; owner checks rate limited per merchant | `test/passport-fetch.test.mjs`, `passport-address.test.mjs`: 127.0.0.1, ::1, ::ffff:127.0.0.1, 169.254.169.254, 10/8, mixed answers, public-then-private rebinding, private and cross-origin redirects, file:/data:/http: redirects, connect mismatch, huge and slow bodies; `passport.integration.test.mjs`: a name resolving to 10.0.0.5 is never fetched |
| T22 | Fake business opens a shop with a trial | Visitors | Passport: server-confirmed NervixPay account, website proof with a random per-passport token (DNS TXT or meta tag), a real priced and described offer of the merchant's own catalogue, manual admin decision (`NERVIX_PASSPORT_AUTO_APPROVE=0`); re-check and suspension revoke | Unit: publish 403 without approved passport; integration: forged `status` ignored, another merchant's or a free listing refused, wrong token fails, only an admin approves, failed re-check revokes |
| T23 | Unlicensed or refunded creator asset placed | Creator revenue | License checked on draft save and publish; refund revokes | Unit: placement without license 403 |
| T24 | Public demo membership (`POST /memberships/demo`) abused or turned into a real one | Revenue, demo integrity | Off unless `NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1`, public demo mode only (live payments cannot be configured there, and the database must be a `demo` one); no order and no payment link, so no webhook or refund can touch it; `source='demo', is_test=true`, ignored when `NERVIXPAY_MODE=live`, never chained into a paid window; one per user (locked check plus a unique index), `browse` + verified public account, per-client rate limit (3, then one per 10 minutes) and the per-user write budget; BUILD alone opens no write (every house and merchant write needs a verified merchant, which only an admin grants, and the public demo has no admin) | `test/memberships-public-demo.integration.test.mjs`: flag off 403, one grant then 409, two parallel grants yield one, 429 after the burst, money routes 403 |
| T25 | Client picks its own price, plan grant or buyer | Revenue | Checkout reads only a plan id; price, currency, network and grants come from `membership-config.mjs`; the buyer is the session user | Integration: a body `priceMinor`, `currency` and `buyerId` are ignored |
| T26 | Demo adapter reached from another machine (a dev proxy) to self-grant | Accounts on a dev machine | `POST /memberships/demo/pay` runs only where demo payments are allowed (test or loopback devCode run, never live or public demo), only for `notFromThisMachine`-clean requests, and only for the caller's own `is_test` order | Integration: forwarded client 403, stranger's order 404 |
| T27 | A merchant links someone else's real NervixPay account (the lookup proves existence, not control), or squats on it to lock the real owner out | NervixPay identity, trust | One account per **approved** passport (partial unique index, `409 nervixpay_in_use`), so an unproven claim never locks the real owner out; the admin decides every passport, sees the account id and how many other passports claim it, and a decision is bound to the reviewed version (`409 review_stale`), so the id cannot be swapped before or during approval. Control (an OAuth-style link or NervixPay KYC) is full M14 (Later) | Integration: an unapproved claim does not block the real owner; a second approval of an id is refused; an id NervixPay does not know is refused; a swap after review or racing the approval is never approved (`passport-review.integration.test.mjs`) |
| T28 | Merchant asserts a passport part or decision through the open client | Verification | Parts are recorded only after the server's own check; patches carry whitelisted part columns; `status`, verdicts and deciders in bodies are never read; admin-only decisions | Integration: a body with `status:'approved'`, `decidedBy` and `websiteVerifiedAt` leaves the passport `incomplete` |
| T29 | A client marks a landmark found without walking to it, writes into another player's journal, or floods the journal (W4) | Journal integrity; database rows | The journal is a keepsake by design: position is client-reported and presence is place-scoped, so the server **cannot and does not** check that the player stood at the landmark, and for that reason no reward, counter, entitlement, price or unlock may ever be derived from `journal_entries`. What the server does enforce: the journal is the session user's (`resolveUser`; a body or query `userId` is ignored), the landmark is an id of `shared/contracts/landmarks.json` and the body carries nothing else (no client time, no free text), one row per (user, landmark) with the first time kept (primary key, a repeat writes nothing), at most one row per contract landmark, so seven per user (the primary key and the closed id list; `JOURNAL_CAP`), a per-client write budget in every mode (20, then one per second; spent before the session lookup and before any database access, though the dispatcher has already read and parsed the request body by then), JSON-only writes with the cookie Origin check, rows deleted with the user | `test/journal.integration.test.mjs` on Postgres: a forged `userId` is ignored, another traveller's journal is untouched, an unknown id is 400 and writes nothing, a client `foundAt` is refused, a replay keeps the first time, five parallel first finds write one row, signed out is 401, a cross-site cookie write is 403, 429 past the burst and keyed on the socket address whatever `X-Forwarded-For` a remote client sends, a user deleted mid-request is 401 with no database detail, `__proto__` and `constructor` are refused, a retired landmark's row never blocks a valid find; `test/journal.test.mjs`; `test/route-classification.test.mjs` (the public demo never accepts a fixture session) |
| T30 | Oversized, stalled or misshapen request body, or any number of slow connections. The dispatcher reads the body before the handler, so before any rate limit, authorisation or webhook signature check: an anonymous client could make the server buffer and parse a body of any size on every request, hold a connection for minutes, fill the logs with handler crashes, or open connections without limit, each holding up to 64 KiB for up to 35 s | Availability: memory, CPU, connections, logs | `readRaw` and `readJson` (`routes/http.mjs`) stop at `MAX_BODY_BYTES`, 64 KiB, sized from the largest body a route keeps whole (a knowledge source, under 51 KB in JSON's longest encoding). A `Content-Length` over the cap is refused unread; otherwise the bytes are counted and reading stops at the chunk that passes it. Every chunk is copied into one buffer that grows up to the cap (`createBodyBuffer`), so a body costs at most the cap however it is chunked: kept chunks made 64 KiB sent a byte at a time hold 13.7 MiB of heap for one connection. The answer is `413 payload_too_large` with the usual envelope and headers. Any body left unread when a request is answered (refused by the cap, refused before its body with 421, 400, 404, 415 or 403, or sent with GET or DELETE) is discarded, never buffered, within 256 KiB and 5 s, and past either the connection is destroyed (`discardBody`, started in the same turn as the answer, before Node's own unbounded drain). A body that does not parse, or parses to anything but an object (`null`, an array, a string, a number), is `400 invalid_json` with fixed text before the handler: the parser's message quotes the input, and `null` made unguarded handlers throw, a 500 and a logged stack per request. `POST /me/journal` alone judges its own body shape (`OWN_BODY_SHAPE_ROUTES`). `createApiServer` (`api-server.mjs`) gives a request 15 s for its headers and 30 s in all, checked every 5 s, so at most 20 s and 35 s in effect, and answers what Node's parser refuses (two `Content-Length` headers, `Content-Length` with `Transfer-Encoding`, headers over 16 KiB, a passed deadline) in the same envelope with the security headers and `Connection: close`. A request answered before its body arrived (a refused or unread body) is not answered again when its deadline passes or its body stops parsing: the connection is closed with nothing more written. A `Content-Length` cannot lie past Node's parser: one smaller than what was sent hands the handler the declared bytes only and the excess is refused as a malformed request (400), one larger stalls into the 408. The raw-body webhook (`rawBodyRoute`, `hmacVerified`) is read by the same `readRaw` under the same cap and handed the exact bytes received, chunk framing removed, so its HMAC covers them unchanged. A client that has gone is not answered. The public demo proxy refuses 256 KiB before the API. Open connections are capped (`connection-cap.mjs`): 1024 in all through `server.maxConnections` (`NERVIX_API_MAX_CONNECTIONS`), upgraded presence sockets included because they stay connections of the same server, so the total must be at least `PRESENCE_MAX_CONNECTIONS` plus 64 or the server refuses to start; and 64 per socket address (`NERVIX_API_MAX_CONNECTIONS_PER_ADDRESS`), presence sockets included. A connection past either cap is closed before anything is read, with nothing written; refusals are counted and logged as counts, at most one line a minute. **Behind the local proxy the API's per-address cap does not apply**: loopback is not counted per address, the trust model of `clientAddress`, because every client arrives from it and the forwarded hop is not known when a connection is accepted. There the proxy protects the API (`scripts/deploy/proxy-limits.mjs`): it knows the client as the address tailscaled wrote into `X-Forwarded-For` (`forwardedFor`, the key of every per-client rate limit, checked by the Funnel go/no-go in `DEPLOY.md`) and opens on the API at most 32 requests and presence sockets per client, 256 requests and 512 presence sockets in all (two pools, so slow requests cannot shut presence out), 768 of the API's 1024; past a limit it answers `429` or `503` with `Retry-After` and opens nothing. A place is held until the upstream request or socket has closed, not until the client has its answer, and an upstream request the API answered before its body arrived is ended with the answer; the proxy's own keep-alive agent opens at most 256 sockets. A request with no address from tailscaled is counted under the loopback address, one shared budget. Not covered: a client with many addresses is many clients. Through Funnel it can fill a proxy pool, and others get `503` from the proxy for that pool until it drains, though the API keeps room; reached directly, the API's per-address cap keys on the whole address, so an IPv6 /64 rotates past it and only the total bounds it. The proxy does not cap its own incoming connections (they cost it a socket and its deadlines, nothing on the API) | `test/request-body.test.mjs`: at the cap, one byte over, a chunked body growing past it with the chunks read counted, a lying and an oversized `Content-Length`, 65,536 one-byte chunks landing in one buffer no larger than the cap, the drain's byte and time limits, its deadline cleared once the body has ended. `test/body-cap.test.mjs`: 413 before the handler and before the webhook's, the server's read bounded for a refused and for every kind of unread body, the connection reused after a drain, a signed webhook body split inside multi-byte characters, or sent chunked, still verifying, nothing written to a client that left, the same behind the proxy. `test/body-cap.integration.test.mjs`: on the real server, cheap public routes and a validly signed oversized webhook are refused, and the largest legitimate bodies are kept whole. `test/invalid-json.test.mjs`: unparseable bodies and each non-object shape, on a fake and on the real route table. `test/api-server.test.mjs`: a stalled body or headers, and ones dripped without ever stalling, get 408 within the deadline plus one check, a request answered early gets no second answer, a `Content-Length` smaller than the body never hands the handler the excess, parser refusals get the envelope, an upgraded presence socket outlives the deadline. `test/connection-cap.test.mjs`: a connection past the per-address or the total cap is closed unanswered while those inside are served, a closed one frees its place, a refused one never held one, no address is kept once its connections are gone, a kept-alive connection is one connection across five requests, upgraded presence sockets count toward both caps and free their place on close, loopback is exempt per address but not from the total, an invalid override or a total without room for presence stops the server, refusals are reported per cap and logged at once and then at most once a minute without an address. `test/deploy-serve-limits.test.mjs`: through the proxy a client past its cap gets 429 and a full pool 503, both with `Retry-After`, and neither reaches the API; a client-written `X-Forwarded-For` entry does not change who is counted; other clients, static files and presence are served meanwhile; an answered or abandoned request and a closed presence socket free their place; with every limit at 1, a client sending unfinished requests that the API answers early never holds a second API connection (counted on the API side) and leaks no place; answered requests reuse kept-alive API connections and never open more than the request limit; the proxy's totals fit under the API's |
| T31 | Untrusted outside text shown to every visitor, and the server's own outbound fetches, for the Market Corner (W7). The tips and market figures come from third-party hosts and are rendered on a public page, on the corner's screen and in its panel; a hostile or broken source could inject markup, oversized text or a link, an overridden URL could point the server at an internal host, a stalled source could hang a refresh, and a bad response could replace good data with an invented neutral value | Visitors' browsers, availability, trust | The server is the only party that fetches. URLs are fixed https addresses; an environment override is accepted only for an allowlisted https host, otherwise the fixed URL is used. Each fetch has a deadline (`withDeadline`, about 8 s), the timer is unref'd, and test mode never touches the network. Text from outside is stripped of control characters, whitespace-collapsed and length-capped per field, with a cap on the number of items; symbols are `[A-Z0-9]` only; numbers must be finite or become null; a response that does not match the expected shape counts as no data for that part. The last good value is kept per part and served with `stale: true` after a failure, and `expired` is computed from the server's clock. The one source field that addresses a named person is never passed on. The client renders every field as text (no `innerHTML`) and the browser calls no outside host (`connect-src 'self'`). The disclaimer (free notes for learning, not financial advice, leverage can lose more than the stake) shows on the page, the screen and the panel, times show as "as of ...", and expired tips are labelled as expired rather than shown as current | Done in #126 and #128 (W7), with an independent security review of #126: unit tests inject `fetch` and a clock (markup, control characters, oversized text, non-finite numbers, wrong shape, stalled and failing fetch, non-allowlisted override, stale serving, expiry); route test (public, GET only, rate limited, 405 on other methods); client test that a markup string renders as text |

## 10. Milestone plan

Sizes: S ≤ 1 session, M 2-3 sessions, L 4-6 sessions. Every milestone keeps the existing Playwright suite green and adds its own tests.

### 10.0 Plan of record

This section is the single plan of record. Since 2026-11-30 it also replaces `docs/BUILD_PLAN.md`: that file now only maps the old ids (F0, S1, V2, ...) to here. States were checked against `main` at `4d7332a` on 2026-12-01. Work orders and the PR template's `Work order:` line use the ids below.

#### Remaining work

| Id | Milestone | State | Size | Depends on | Next action |
|---|---|---|---|---|---|
| E0 | Foundation: E2E suite green on `main` | open (116 passed, 10 failed, 3 skipped of 129 on `41d978e`, GPU, busy machine; STATUS.md). CI now fails on a failing server test (#68), and the server failures it had been hiding are fixed (#62, #66, #78, and a real lost-update race in conversations, #79) | M | none | Fix the door label over the side menu (`starting-journey`), the three avatar specs left by the AV2 default, `casino-stairs-collision` and the WebGL clarity gate; settle the two `street-walk` flakes; then a full run on an idle machine with a fresh E2E database |
| C | Foundation: binary reconcile; consumers read the district spec | waiting for an owner (B, D merged) | M | B, D (merged); one owner with a clean `main` checkout | One owner, working from a clean `main` checkout, rebuilds GLB, manifest and lightmaps with `build-district.mjs`; Blender, app and server read the spec, not drift-tested constants; clean `git status` |
| B5 | Second street / district chunks | unblocked (B, D merged) | L | B, D | Claim the district `.blend` with a draft PR, then migration 020, second-street content in the district `.blend`, rebuild with `build-district.mjs`, `district2` E2E. Acceptance: chunks load and unload per district; a keyboard and mouse E2E walks to the new-street door and back to the right threshold; chunk budget holds per district; desktop and mobile frame times recorded |
| V2 | Fidelity: baked lighting | partial (bake scripts, `ar_lightmap`; r1 49.0% per the `7c647b7` commit message, no judge record committed; r2 unjudged) | L | V1, B | Full-district bake through `build-district.mjs` (HDRI/sky, ACES/sRGB, SSAO and bloom); decide how it relates to Q2 (Appendix A). Acceptance: light and shadow elements improve in a judged rubric delta; FPS budget holds on GPU and is recorded |
| V3 | Fidelity: PBR materials | partial (`arrival_matlib.py`, `arrival_tex_r2.py`) | L | V2, Q3 | Material pass across the district; KTX2 under Q3; the kits re-append the shared material library. Acceptance: paving, facade and fountain re-scored; chunk budget holds |
| V4 | Fidelity: set dressing and density | partial (`arrival_density.py`, `arrival_dressing.py`, `arrival_props.py`, Rodin fountain PR #32) | L | V3 | District-wide dressing, a judged score. Acceptance: `frametime.spec.ts` shows no hitch over 100 ms on foot; frame-time trace in `docs/PERF.md` |
| V5 | Final judged A01 scorecard | open | M | V4, B5 | Run the 3-judge protocol (D11) with the city populated in the judged frame (crowd, NPCs, houses, signboards) and the strip reference \| Blender `CAM_A01` \| game; commit the scorecard and `compare-A01-final.png`; replace the provisional 42.7 pre-score in `a01-rubric.md`; Dan gives final approval. Target: 95-99% A01, 60 fps desktop, 30 fps phones |
| Q1-rest | WebGPU leftovers | partial (the precompile is in: `scene/arrivalCompile.ts`, gated by `e2e/first-draw-stall.spec.ts`; longest entry freeze at a 4x slower CPU 2683 ms to 650-850 ms on WebGPU, `docs/PERF.md`) | S | Q1 | Stage the shadow pass over the first frames (three's `ShadowNode` skips it during `compileAsync`), then tighten the limits in `first-draw-stall.spec.ts`; precompile the tier-change rebuild's shadow map; a per-tier fps gate (can land with Q3's fps gates) |
| M4-rest | Passport re-check scheduler | open | S | M4 | Install launchd or cron for `server/scripts/passport-recheck.mjs` before any deploy that relies on passports |
| M4-pilot | Visible guest house previews and gated storefronts | planned | M | M4 | Give free verified World accounts a visible locked house preview on designated plots; public entry needs an active subscription, verified NervixPay setup, and an eligible product. |
| M4-pilot-connect | Read-only NervixPay test connection | planned | S | M4-pilot | Verify one consenting test merchant against NervixPay’s scoped merchant endpoint without enabling checkout. |
| Q3 | Asset quality and delivery | open | M | B, C | KTX2/Basis, meshopt and LOD via gltf-transform, HDR environment; budgets from the district spec |
| W1 | World content: landmarks, guide stories, a playable Lost Seals | done (PRs #60, #61): seven landmarks placed from the Blender export, the guide lists them with bearings and stories, and `e2e/lost-seals.spec.ts` plays the quest to three seals | M | E1 | Follow-ups: a guide character to walk up to; a visible seal object at each landmark; landmark anchors in the district spec once C lands, instead of object names |
| W2 | World content: townsfolk voices | done (PRs #63, #65): 64 caption lines across four roles, one bubble at a time, nothing in the first frame; every second line points the way to the quest's next step | S | C8 | Follow-ups: a size cap for a bubble at close range; voices on the software tier, where there are no pedestrians |
| W3 | World content: the Traveller's Handbook | done (PRs #67, #76): a searchable side panel, facts pinned to their sources in unit tests, no fixture merchant named | S | none | Keep it true: a change to controls, access levels, landmarks or the quest fails its tests until the text follows |
| W4 | World content: the traveller's journal | done (PRs #69, #71, #75): the landmarks contract, migration 034 and `/me/journal`, the Journal panel and its notice; security-reviewed | M | W1 | None open. The journal carries no reward on purpose: the server does not check the player stood at the landmark (T29) |
| W5 | World content: postcards | done (PR #73): photo mode on P or the menu, a captioned PNG on both backends, no network request | S | none | Follow-ups: postcards inside the salon and the 2560 px cap in the committed E2E |
| W6 | World content: compass strip | done (PR #72): landmarks and the quest's destination on a band that slides as the player turns; hidden in the first frame | S | W1 | Follow-up: check landscape phones |
| W7 | World content: the Market Corner | **done** 2026-12-06 (#125 work order, #127 contract, #126 `GET /market`, #128 the corner and public page, #129 guide tip and Handbook chapter, #130 docs). Work order added 2026-12-06. The owner decided on 2026-12-06: (1) **guests** read the tips and market summary on a public page linked from the landing page, with no sign-in and no change to the access rules, while signed-in players walk to the corner, sit facing a big screen and open a 2D panel with the full tips; (2) **form:** an open-air corner on the square, drawn in code, outside the arrival first frame and near the town guide (about x 21-26). This is explicitly provisional: a Blender-modelled room is a world-art follow-up that the owner may pick at 1000 GitHub stars; (3) **cadence:** the server re-reads everything every 4 hours, SemeOS keeps its own 12-hour tip schedule and tips show their own time. No paid API and no keys | S | W1 | Five PRs, in this order. 1. **Contract:** `shared/contracts/market-room.json` (version 1: payload limits, refresh hours, corner placement) with its test in `shared/contracts/districts/`. 2. **Server:** `market-feed.mjs` and `GET /market` (section 5, T31), with route counts and the `DEPLOY.md` tooling. 3. **Client:** corner, screen, seats, panel, and the public page linked from the landing page. 4. **Announce:** a guide tip, a Handbook chapter, a landing-page activity and a call to star the repository. 5. **Docs:** README, PROGRESS, STATUS. Done when: a signed-out guest reads fresh tips and the market summary on the public page; a signed-in player sits at the corner and opens the same text in the panel; every text field is capped and shown as text; a failed refresh serves the last good value marked stale, never an invented one; tips past their expiry say so; the disclaimer shows on the page, the screen and the panel; no request leaves the browser for any host but its own; first-frame and CSP checks unchanged. Walking the square as a signed-out guest stays a separate, later item (the Visitor row in section 2.2); this work order does not change it |
| M2 | Character in under 60 seconds | partial (preset + hero-body path, PRs #26, #29-#31) | M | none | Decide: keep preset + body ids (rewrite M2, release 023) or build the avatar-spec design |
| M3 | Memberships (leftovers) | partial (PR #19) | M | open decision 6; a NervixPay test-mode round trip | Campaign pay through the dispatcher; renewal reminders; refund-queue view; link expiry; live checkout; decide whether a nightly grace/lapse job is needed |
| M5 | HouseDesign v1 and honest houses | open | M | M4 | Start: 027, `house-design.schema.json` v1 |
| M6 | Build Mode with catalogue parts | open | L | M5 | After M5 |
| M7 | Product photos and asset quarantine | open | M | M4; open decisions 4, 5 | Needs the second domain first |
| M8 | Night Shift v1 with keep-yesterday | open | L | M5; B, C | Build on `build-district.mjs` and `check-world` |
| M9 | Counter Apps with server rules | open | M | M4 (M3 for paid causes) | Replace the hardcoded `apps.mjs` demo apps |
| M11 | Social presence and discovery | open | L | M4; D | Uses D's district-scoped presence ids |
| M12 | Creator Asset Market | open | L | M7, M3; open decision 7 | After M7 |

Later (Appendix A, unscheduled): M10, house/app templates, Q2, Q4, full M14, multi-instance, a first-person camera toggle (D6).

Order for the rest of the foundation: the E0 fixes (#44, #47), then C; re-pin STATUS after each merge.

#### Done

| Id | Milestone | Evidence |
|---|---|---|
| A1, A2 | District spec, schema, drift tests; CI `check-world` job | PR #33 (`ce91ea4`) |
| E2 | Delete legacy builders (`build_district.py`, `build_m0.py` and 4 more) | PR #38 (`d9e9ac3`) |
| B | `build-district.mjs`, deterministic build with input stamp | PR #36 (`2c76509`) |
| D | Generic district loader, district-scoped ids, `?district=` | PR #37 (`0f6d737`) |
| F | One plan of record, STATUS pinned to a commit | PR #39 (`6bb5b53`); STATUS re-pinned to `4d7332a` on 2026-12-01 |
| E1 | Retire `CityScene` and the `/manifest.json` fallback | PR #43 (`e3e75ed`); follow-ups: dead `replacesChunks` (contracts), stale "API offline" text, unused `app/public/manifest.json` and root GLBs (world-art) |
| M1 | Platform safety baseline | PR #16 (`5aa456d`) |
| M4 | Deed flow and Business Passport (incl. M14-lite) | PRs #23 (`ccb912c`), #25 (`e0a9214`) |
| Q1 | WebGPU renderer with WebGL fallback | PR #14 (`64401ca`) |
| F0, F1 | Server and client seams | `5d0170c`, `348f129` (`App.tsx` is 249 lines; F1 aimed for under 200. No record that F1's gate, the first-frame pixel-diff against V0's handoff frame, was ever run; the per-backend first-frame score gate of Q1, `first-frame-quality.spec.ts`, took its place) |
| S1-S4 | Merchant authority, server pricing, private conversations, session-bound presence | `902a1a6`, `52d7605`, `1b908f2`, `be34293` |
| V0, V1 | A01 target square; rubric, camera harness, baseline 34.4% (commit message of `1502c4e` only; the committed rubric shows a provisional 42.7) | `834e105`, `1502c4e` |
| B1, P1 | Plot registry (017), listing display schema (018) | `9bc02d8` |
| B2 | Plot and door contract in the slice | `db8d28e`, `3312750` |
| B3, C5, P5 | House directory, avatar presets, one catalogue per house | `58f5108` |
| B4, P3, P4 | Signboards and interiors, product slots, owner listing editing | `376e7f7` |
| K1, K2, K3 | Character, house and product kits | `f7e1517`, `c9913ac`, `eae3a49` |
| C3, C4, CT3 | Place rooms, tick snapshots, player chat | `57a5591` |
| C6, C7, C8 | Crowd, skinned avatars, fixture walkers and merchant NPCs | `079dc82`, `8e1c0c1` |
| C9 | Presence privacy (019) | `98b01cd` |
| CT1, CT2 | Controls coverage; talk to the merchant | `b9103d9`, `fe69491` |
| CT4, CT5 | Touch controls; control settings | `d72032e` |
| CT6 | Camera zoom | PR #9 |
| AV1, AV2 | K1 avatar look; Rodin hero bodies in presence | PRs #26, #29, #30, #31 |

#### Conventions still in force

- **Slice files.** The slice-file token ended when #36 merged. `nervix_city_slice_01.blend` is now a git-ignored build intermediate that `build-district.mjs` copies from the district `.blend` on every build. `app/public/slice/` (manifest, GLBs, `build-stamp.json`) is rebuilt with `build-district.mjs`, never edited, and its stamp must verify. The district `.blend` follows the binary-file rule (`docs/operating-model.md` section 1): claim it with a draft PR before editing. V2-V5 and B5 are no longer ordered by a token. Changes to the stamped build scripts (`arrival_*.py`, `export_arrival_slice.py`) each rewrite `build-stamp.json`, so the second one to merge rebuilds.
- **Kit `.blend` files** have exactly one owner each. Kits may open other `.blend` files read-only to append materials.
- **District check.** The build stamp and `check-world` (#36) prove the district inputs. The district-spec sha256 check stays dormant until C.
- **Shell files.** Lanes ([`docs/operating-model.md`](../operating-model.md), the Lanes CI check) replace the old shell token and lead-only docs. Still, avoid two open PRs that edit `App.tsx` or `SceneView.tsx`.
- **Migrations.** [`server/db/migrations/README.md`](../../server/db/migrations/README.md) is the only ledger. Unused reservations: 020 (B5, out-of-order rule), 023 (M2), 027-033 (M5, M6, M7, M8, M9, M11, M12).
- **Two place ids.** Server-facing code uses `placeId()` (contract ids from `shared/contracts/place-ids.json`); `placeKey()` (`app/src/world/place.ts`) is only for `data-place` and `__nervixPlace`.
- **E2E runs are serialized** on ports 28797/25183, or on per-run ports via `E2E_API_PORT`, `E2E_WEB_PORT`, `E2E_DB`. Every milestone gets its own spec file, and no milestone appends to `route.spec.ts`.
- **Concurrency.** Run at most two or three workflows at once, so GPU E2E runs stay serialized.
- **Standard proof:** `cd server && node --test test/`; `cd app && pnpm exec tsc --noEmit && pnpm test`; GPU Playwright with fixtures; for visual work, reference | Blender | first game frame from the A01 camera (`AGENTS.md`).

#### Defaults from the old build plan (D1-D15)

| # | Default | State |
|---|---|---|
| D1 | Fixtures plus users who sign in; no bulk NervixPay user data | in force |
| D2 | Merchant verification by local admin, with fixtures | in force (the passport adds admin decisions, 7A) |
| D3 | `GET /world/houses` at BROWSE and above | overridden: public, rate-limited |
| D4 | One house per owner | changed: one house per merchant (017) |
| D5 | BUILD only under test | updated by M3: BUILD via membership in demo and test; live off |
| D6 | Third-person over the shoulder; A01 is a fixed pose | in force; the first-person toggle promised for CT5 was not built and is now Later |
| D7 | Script-built assets plus allowed CC0; no paid generation unless Dan starts it | in force |
| D8 | Merchant replies are captions only | in force |
| D9 | Place-wide chat, no retention, moderated, rate-limited | in force |
| D10 | Names visible; 200 players per room (`MAX_PLAYERS`) | in force |
| D11 | Rubric: weighted ≥ 95%, no element below 85%; 3 model judges, Dan decides | in force |
| D12 | `builder_offerings` is the single catalogue | in force |
| D13 | Offline `localProvider`; `AGENT_MODEL_*` optional | in force |
| D14 | Touch works; no mobile fps floor | partly superseded: 30 fps on phones is a target, not a gate |
| D15 | Fix doc drift; STATUS pinned to a commit | in force |

### M1 - Platform safety baseline (S, shippable)
**State: done** (PR #16, `5aa456d`). Campaign pay still returns 403 until M3 wires it to the dispatcher.

**Scope** (no new features):
1. `routes/campaigns.mjs`: create requires the verified owner (`requireMerchantOwner`); pause and cancel require ownership only (`requireOwnershipOnly`), since stopping an ad must work for a suspended or lapsed owner; price from `ad_placements`; `POST /campaigns/:id/pay` ignores `verified:true` and returns 403 until M3. Migration `021_trust_fixes.sql`.
2. `PATCH /merchants/:id/agent` writes `merchants.agent_config` for that merchant only; `agentConfig` in `routes/agent.mjs` falls back to the frozen `DEFAULT_AGENT_CONFIG`.
3. `GET /merchants/:merchantId/products` hides suspended, unverified and unpublished merchants from strangers (`publiclyListed`). `/businesses/:id/catalog` (`catalogVisible`) uses the same shared `publiclyListed` rule (house published, merchant verified and not suspended); anyone else sees it only if they may edit that house (EGM M3).
4. `POST /session` outside public demo refuses `body.userId` unless `NODE_ENV=test`.
5. `startup-guard.mjs` (`startupRefusal`): outside the public demo, a non-loopback `HOST` (default `127.0.0.1`) needs both an email provider and live NervixPay, and `NODE_ENV=test` is not exempt off loopback (T4, C1); `trustedHosts` + `hostRefusal` answer 421 for foreign Host names in devCode runs (T4b). `routes/orders.mjs`: the demo settle routes (`/orders/:id/events`, `/fulfil`, `/refund`) run only in a test run or a loopback devCode run, and there only for this machine's own clients (`local-only.mjs`, see item 9).
6. `routes/dispatch.mjs`: JSON-only writes (415), same-origin check for cookie writes (403) that compares the full origin (scheme, host and port), not the host alone (EGM M4); raw-body routes are marked per route (`rawBodyRoute` in `routes/write-guard.mjs`), keep the Origin check unless HMAC-verified, and keep the marker through the public demo wrappers (EGM M5); API responses carry `nosniff` and `Referrer-Policy: strict-origin` (`SECURITY_HEADERS` in `routes/http.mjs`); pages from `serve.mjs` carry `no-referrer`.
7. Sign-in limits in every mode, codes burned after 5 misses (H1, migration `022_code_attempts.sql`).
8. Route classification test; `NERVIXPAY_BASE_URL` in `FORBIDDEN_ENV`.
9. devCode runs answer only this machine (EGM H2): `POST /auth/signup`, `/auth/login` and `/auth/verify` return `403 devcode_local_only` when `notFromThisMachine` (`local-only.mjs`) holds: a non-loopback trusted client address (right-most `X-Forwarded-For` hop from a loopback socket), any non-loopback forwarded hop or `X-Forwarded-Host`, an RFC 7239 `Forwarded` header, or a non-loopback (or `null`) `Origin`. The Vite `/api` and `/presence` proxies set `xfwd`, so a Vite server reached from another machine forwards that client's address and is refused; the demo settle routes apply the same check (`demo_only`). Codes are consumed atomically against their attempt budget, so parallel guesses cannot outrun the burn (EGM R2).
10. Owner-only and anonymous reads (EGM L1, L2): a merchant's app connection `config` is returned only to that merchant's owner; anonymous `POST /session` writes no `users` row.
11. Presence WebSocket upgrades get the same Host guard as HTTP (EGM L3): `verifyClient` in `presence.mjs` calls `hostRefusal` with the trusted-host list.
12. Request body limits (T30, added after M1 shipped). The dispatcher reads the body before the handler runs, so `routes/http.mjs` caps it while reading: `MAX_BODY_BYTES` is 64 KiB for JSON and raw bodies alike, a `Content-Length` over it is refused without reading, and a body that passes it is refused at that chunk (`413 payload_too_large`, never the handler). The number comes from the routes: the largest body any route keeps whole is a knowledge source (8000 characters, under 51 KB even when JSON escapes every one), an agent message is under 37 KB, every other write is a few kilobytes and a NervixPay webhook delivery is 13 short fields, so no route has its own cap and the dispatcher has no per-route override yet: the readers take a `maxBytes`, and the first route that needs more (uploads, M7) adds a marker next to the route, like `rawBodyRoute`, with its own test. The cap bounds memory, not only bytes: chunks are copied into one buffer that doubles from 1 KiB up to the cap (`createBodyBuffer`) and are not kept, because one Buffer per socket read let a 64 KiB body sent a byte at a time hold 13.7 MiB of heap (53 MiB resident) for a single connection; the same drip now holds the 64 KiB buffer. Every answer goes through one `reply` in `routes/dispatch.mjs` that sends it and, in the same turn, starts `discardBody` on whatever body the request still carries: one the cap refused, one never read because the request was refused first (421, 400, 404, 415, 403), or one sent with a method that takes none. The rest is discarded within 256 KiB and 5 s and the connection is destroyed past either; it is not cut off at once, because closing a socket with unread bytes resets it and a client still uploading then sees a broken connection instead of the answer, and it is not left to Node, whose own drain of an unread request has no byte limit and starts on the tick after the response finishes. 256 KiB is the public demo proxy's own cap, so whatever the proxy forwards gets its answer. A client that has already gone is not answered. A JSON write hands its handler a plain object: a body that does not parse, or parses to `null`, an array, a string or a number, is `400 invalid_json` with fixed text before the handler (`null` made handlers that read a field off their body throw: a 500 and a logged stack per request). `OWN_BODY_SHAPE_ROUTES` in `routes/write-guard.mjs` names the one route that judges its own body shape, `POST /me/journal` (it answers `invalid_journal`); a marker on the route would be the better home once that file is free to edit. `api-server.mjs` (`createApiServer`) sets the deadlines for receiving a request, 15 s for the headers and 30 s in all (Node's defaults are 60 s and 300 s), the proxy's values; Node acts on a passed deadline at its next connection check, set to 5 s (default 30 s), so the bounds in effect are 20 s and 35 s. Its `clientError` handler answers what Node's parser refuses, and a passed deadline, in the API's envelope with the security headers and `Connection: close` (Node's own reply is a bare status line), keeping Node's statuses (400, 408, 413, 431). The deadlines are totals from the start of the request, not idle times, so a body dripped a byte at a time is cut off like one that stalls. The handler writes nothing when the request the error belongs to already has its answer (`alreadyAnswered`: the dispatcher answers a refused or unread body before it has arrived, and a 408 after that answer would be read as the answer to a request never made); the connection is only closed. Open connections are capped in `connection-cap.mjs`: `server.maxConnections` is 1024 (`NERVIX_API_MAX_CONNECTIONS`) and one socket address may hold 64 (`NERVIX_API_MAX_CONNECTIONS_PER_ADDRESS`), so the deadlines bound each connection and the caps bound how many there are: at 64 KiB a body, 1024 connections hold 64 MiB at most. Presence sockets are upgraded on this server and remain its connections, so both caps count them; the total must be at least `PRESENCE_MAX_CONNECTIONS` (400) plus 64 for HTTP, checked at startup with the other config (an invalid value stops the server). 64 per address is about nine browsers behind one shared address (six HTTP connections and a presence socket each) and takes 16 addresses to fill the total. A connection past a cap is destroyed unread and unanswered: an answer would cost a write per connection of a flood. Loopback sockets are not counted per address, the rule `clientAddress` already follows (`client-limiter.mjs`): they are the local proxy or this machine, and the client behind the proxy is known only from the `X-Forwarded-For` hop of a request, which a connection does not have when it is accepted. Refused connections are counted per cap and logged as counts only, the first at once and then at most one line a minute (`createRefusalLog`). Behind the proxy the API's per-address cap therefore does not apply and its total alone would let one client shut everyone out, so the proxy bounds what it opens (`scripts/deploy/proxy-limits.mjs`). The proxy can tell clients apart where the API cannot: its own socket peer is tailscaled on loopback, and the client is the right-most `X-Forwarded-For` entry, written by that hop (`forwardedFor`; the Funnel go/no-go in `DEPLOY.md` checks that tailscaled writes it and that a client cannot). Per client address it holds at most 32 API requests and presence sockets together (the demo's 8 presence sockets and a browser's six HTTP connections, four times over for a shared address); in all, 256 API requests and 512 presence sockets, separate pools so that slow requests cannot shut presence out, and 768 together so that the proxy cannot fill the API's 1024 by itself. Past a limit it answers `429` (the client's cap) or `503` (a full pool) with `Retry-After: 1` and `Connection: close`, and opens nothing on the API; a place stands for a connection to the API, so it is freed only when the upstream request has closed (`close` on the request) or the upstream presence socket has, never merely because the client has its answer. The difference matters because the API answers a request it refuses before the body has arrived and then waits up to 5 s for the rest: giving the place back with the answer let one client, sending a head and one byte again and again, hold several API connections with a limit of one. When the answer is over the proxy therefore ends an upstream request that is not finished (the client gone before its answer, or the answer early), and reads and drops what the client still sends. An answered request's socket is not closed but returned idle to the proxy's own keep-alive agent, still one of the API's connections until the API's keep-alive timeout; that stays inside the limit because an idle socket is reused before a new one is opened, and the agent's `maxSockets` is the request limit, so a miscount would make a request wait rather than open one more. The limits are constants sized against the API's defaults: an operator who lowers `NERVIX_API_MAX_CONNECTIONS` under 768 plus headroom gives that guarantee up. Not covered: a client with many addresses counts as many clients. Through Funnel it can fill a proxy pool, and other clients then get `503` for that pool until it drains (the API itself keeps room, and the other pool is untouched). Reached directly, without the proxy, the API's per-address cap keys on the whole address, so a client with an IPv6 /64 can use a new address for each connection and is bounded by the total alone. The proxy does not cap its own incoming connections: one costs it a socket for at most its request deadlines and nothing on the API.

**Acceptance**: unit tests for each item above and threat rows T1-T5 (T30 for item 12); E2E suite green; `e2e/campaign-auth.spec.ts` for non-owner AdsPanel actions.

### M2 - Character in under 60 seconds (M)
**State: partial.** Built differently: preset and hero-body ids (`avatar.mjs`, `avatar-presets.json`, `avatar-bodies.json`, `GET`/`PUT /me/avatar`, hero body in presence; PRs #26, #29-#31). Not built: 023, the avatar-spec schema, `GET /avatars/:hash`, `specHash`, `dressFromSpec`, `features/characterCreator/`. Open: keep the preset path and rewrite this scope, or build the spec design.

Scope: migration 023; avatar-spec schema and palette contract; `avatar-spec.mjs` with `presetToSpec`; `GET /avatars/:hash`; presence carries `specHash`; `dressFromSpec`; `features/characterCreator/`. No membership.
Acceptance: unit rejects unknown parts, off-palette colours, oversized arrays; stable hash; reducer immutable. E2E: guest finishes a character within 60 s; look persists after sign-in; a second context sees it; malformed PUT 400.

### M3 - Memberships (M)
**Gate**: production email provider configured. Scope: migration 024 and the merchant status part of 025; `membership.mjs`, `payments-webhook.mjs` with status codes passed through `createRequestHandler`; plans (Free, Creator, Merchant, Both), trial, checkout, `/me/membership`; webhook creates a pending merchant; grace/lapse job; campaign pay wired to the dispatcher; demo adapter; public-demo entries; `membershipPanel.tsx`.
Acceptance: unit one test per row of the 4.1 table; one trial per kind; Both grants two entitlements; concurrent renewals chain; demo rows ignored in live mode; public demo checkout 403. E2E (demo adapter): buy, panel shows Active only after the signed webhook. Live mode stays off until a NervixPay test-mode round trip confirms `payment_link_id` and refund event semantics.

**State: partial** (PR #19, `631ceb8`). Done: migration 024, plans, trial, checkout, cancel, `/me/membership`, the signed webhook, the demo adapter and public demo membership, the client panel and `app/e2e/membership.spec.ts`. The merchant status part of 025 landed with M4. Open: campaign pay through the dispatcher, renewal reminders, an admin refund-queue view, expiring the NervixPay link with the order, live checkout (needs open decision 6 and a NervixPay test-mode round trip that confirms `payment_link_id` and refund semantics). Membership state is computed on read, so decide whether the nightly grace/lapse job is still needed (for example to close lapsed houses).

### M4 - Deed flow and Business Passport (M, includes M14-lite)
**State: done** (PRs #23 `ccb912c`, #25 `e0a9214`). Migrations 025 and 026, the passport (7A), publish and unpublish, the Coming-soon scaffold, the deed wizard, `/h/:slug` deep links; E2E `deed-flow.spec.ts` and `passport.spec.ts`. Leftovers: `server/scripts/passport-recheck.mjs` is not scheduled in deploy (M4-rest); revoking a passport already closes the house (`closeMerchantHouses` in `server/src/store/passports.mjs`); NervixPay account control (T27) is full M14 (Later).

Scope: rest of 025 and 026; `routes/plots.mjs`; `authorizeDraftEdit` / `authorizePublish`; publish/unpublish; scaffold and "Coming soon" sign; `features/deedWizard`; passport checks and admin queue (7A); `/world/houses` adds slug and stage; `/h/:slug`.
Acceptance: unit concurrent holds yield one winner; expired hold frees plot; pending merchant can draft but not publish; no passport, no publish; route-to-authorizer map test; 7A tests. E2E: member holds a plot, completes the passport, admin approves, owner publishes, second context enters the open shop.

### M4-pilot - Visible guest house previews and gated storefronts

Work order: M4-pilot  
Lane: server, client  
Goal: A free, email-verified World account with a completed profile can put one visible, locked house preview in the city. The same house can open only after an active World merchant subscription, reviewed NervixPay setup, and an approved, active product.  
Done when: Guest previews are restricted to a configurable subset of street plots and use the existing time-limited, non-renewable hold, one-house limit, and cooldown. Visitors see the existing closed construction exterior but get no public entry, checkout, private metadata, or unreviewed merchant branding. Owners can configure their own draft; normal paid builders and the public demo are unchanged. Existing publication, owner, moderation, plot, approved Business Passport, and current offer gates continue to apply. The signup experience explains which conditions open the doors.  
Out of scope: Production launch, auto-approval, billing changes, enabling live World payments, replacing the existing NervixPay review with an account-linking integration, and external outreach.  
Handoff to: Dan, for review and pilot rollout approval.

### M4-pilot-connect - Read-only NervixPay test connection

Work order: M4-pilot-connect  
Lane: server  
Goal: In isolated World staging, the owner of the pilot shop can use the existing Business Passport flow to confirm their own NervixPay test merchant account via the scoped merchant profile endpoint.  
Done when: The read-only request uses `GET /api/v1/merchant` and a test credential limited to `merchant:read`. The server binds the result to one World owner and one NervixPay merchant, rejects other owners, mismatched IDs, live mode, suspended or incomplete accounts, and never exposes the credential. The feature fails closed outside explicit isolated staging and does not change checkout or payment mode. Cover the full Passport flow against the provider contract in tests.  
Out of scope: Production account linking, live payment or checkout changes, credentials from chat, changing the live World site, and production rollout.  
Handoff to: Dan, for the staging rehearsal with one merchant.

### M5 - HouseDesign v1 and honest houses (M)
**State: open.** Only migration 027 is reserved.
Scope: migration 027 and backfill; `house-design.schema.json` v1; draft/publish/restore with `baseVersion`; `interiorThemes.ts`; houses rendered from the stored design.
Acceptance: validator rejects unknown ids, URLs, extra keys; stale baseVersion 409; backfill idempotent. E2E: owner switches cafe to gallery and publishes; a visitor sees the change.

### M6 - Build Mode with catalogue parts (L)
**State: open.** Only migration 028 is reserved.
Scope: K4 parts kit and validator; migration 028; `interior.placements`; server budgets; `features/buildMode`.
Acceptance: off-grid, unknown part, over-budget rejected; client and server validators agree on a shared corpus. E2E: owner places 5 parts and publishes, visitor sees them; non-owner 403.

### M7 - Product photos and asset quarantine (M)
**State: open.** Only migration 029 is reserved.
Scope: migration 029; quarantine upload; isolated worker; quotas; admin moderation; approved photos as shelf cards.
Acceptance: polyglot, bomb, mismatched magic, oversize rejected; GPS EXIF absent; pending/rejected never served; merchant A cannot attach to B's listing. E2E: upload, approve, visitor sees the card.

### M8 - Night Shift v1 with keep-yesterday (L)
**State: open.** Only migration 030 is reserved.
Scope: migration 030; `pipeline/nightshift/`; `GET /world/release`, admin rollback; `world/release.ts`.
Acceptance: allowlist refuses district-saving scripts; district sha unchanged; injected house failure gets `kept_previous`; global failure leaves `world_release` unchanged; paid flag rejected without TTY. E2E: client loads the new build; rollback restores previous; hash mismatch falls back.

### M9 - Counter Apps with server rules (M)
**State: open.** Only migration 031 is reserved.
Scope: migration 031; `app-manifest.schema.json` with declared rules; registry routes, install/pin/rollback per anchor; the 3 hardcoded `apps.mjs` apps become seeded first-party counter apps; `CounterApp.tsx`; owner confirm panel; loyalty, booking and menu widgets.
Acceptance: unknown widget, scope, anchor or cause rejected; visitor write to `storage.shop` 403; counters move only from `order_paid`/`owner_confirm` causes and a replayed cause changes nothing; revoked version unmounts. E2E: owner installs loyalty; a paid demo order adds a stamp; owner redeems the reward; public demo shows only seeded apps.

### M11 - Social presence and discovery (L)
**State: open.** Only migration 032 is reserved.
Scope: migration 032; follows, guestbook, shop events, emotes; server-side `house_visit_daily` and `verified_visits`; ratings after a verified visit; `/world/discover`, Directory Board tabs, search, Wayfinder; Gazette "new this week".
Acceptance: guestbook moderated and 1/day; aggregates contain no user ids; rating without verified visit 403; ranking ignores client input. E2E: follower sees "Open now"; visitor rates and the house rises in discovery.

### M12 - Creator Asset Market (L)
**State: open.** Only migration 033 is reserved.
Section 7B.

### Quality track
Goal: 95-99% on the judged A01 rubric from the matching camera, at least 60 fps on the reference desktop and 30 fps on phones. three.js stays the engine and the world stays web-first.

- **Q1 - WebGPU renderer (M).** **State: done** (PR #14, `64401ca`). `render/backend.ts` picks WebGPU when a hardware adapter exists and falls back to WebGL; `?renderer=webgl|webgpu` overrides it. There is no `VITE_RENDERER` flag. TSL ports live in `app/src/render/webgpu/`; a first-frame gate runs per backend. Open: the WebGPU first-draw compile stall (about 5 s on the live demo) is hidden, not removed (no `compileAsync` precompile); a per-tier fps gate is not verified. The original plan follows. The GLSL code that had to be ported to TSL (from `app/src/scene/`):

  | File | What | Port |
  |---|---|---|
  | `skyShader.ts` (`skyMaterial`) | `ShaderMaterial`, time uniform | TSL node material |
  | `waterMaterials.ts` (`waterMaterial`, `withClock`) | `ShaderMaterial` per water kind | TSL node material |
  | `agxToneMapping.ts` | `ShaderMaterial` AgX pass | built-in AgX tone mapping or TSL pass |
  | `bakedDetailShader.ts` | `onBeforeCompile` on `MeshBasicMaterial` | TSL node material (no `onBeforeCompile` in WebGPU) |
  | `ArrivalAmbientOcclusion.tsx` | WebGL `EffectComposer` chain; `gl.getContext()` tier probe | TSL post-processing (`PostProcessing`, GTAO node); probe via renderer backend |
  | `Pedestrians.tsx`, `ArrivalSquare.tsx` | `renderTier(rendererName(gl.getContext()))` probes | backend-neutral tier detection |

  2D `canvas.getContext("2d")` uses (`ContactShadow.tsx`, `PlazaDressing.tsx`, `SetDressing.tsx`, `world/signboard.ts`, label textures in `world3d/`) feed `CanvasTexture` and work on both backends. Acceptance: the A01 camera renders on both backends; existing E2E green with the flag on and off; an fps gate per tier; before/after frames from the same camera.
- **Q3 - Asset quality and delivery (M).** **State: open.** KTX2/Basis textures, meshopt geometry and LOD chains via gltf-transform; HDR environment lighting; higher-detail landmark meshes. Acceptance: the budgets in `shared/contracts/districts/nervix_city_district_01.json` hold (enforced by `check-world`); load time and fps gates pass.

## 11. Risks and open decisions

Only business decisions are listed.

1. **Membership prices** are set (2.1) and configurable; confirm the USDC network and whether a yearly plan is wanted. M3 defaults awaiting Dan's confirmation, all in `membership-config.mjs` with env overrides: Free $0, Creator 299, Merchant 799, Both 999 USDC cents a month on polygon; 30-day period; first month free (30-day trial, once per kind); 14-day grace; a pending checkout expires after 60 minutes; a public demo membership lasts 7 days and is off unless `NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1`; Both may not cost more than Creator plus Merchant.
2. **Grace and retention lengths.** Proposed: 14-day read-only grace, then "closed for renovation"; how long a lapsed merchant keeps their plot.
3. **Merchant verification staffing.** Admin passport decisions first; NervixPay KYC as default verifier is full M14 (Later). Who staffs the queue, with what turnaround. M14-lite defaults awaiting Dan's confirmation, all in `passport-config.mjs` with env overrides: approval is manual (`NERVIX_PASSPORT_AUTO_APPROVE=0`); approved passports are re-checked every 24 hours and revoked on any failed part (`NERVIX_PASSPORT_RECHECK_HOURS`); strictness: the website proof is DNS TXT or homepage meta tag, the NervixPay check is existence only (control is Later, T27), the offer needs an active listing above zero with a description (`NERVIX_PASSPORT_OFFER_NEEDS_DESCRIPTION=1`, until M7 photos); a rejected passport may be resubmitted by the owner's own check (`NERVIX_PASSPORT_ALLOW_RESUBMIT=1`) once a part input changed or after 24 hours (`NERVIX_PASSPORT_RESUBMIT_COOLDOWN_HOURS`); suspension revokes and reinstating does not restore; revocation removes the verification the approval gave (a merchant verified before its passport keeps it; alternatively verification could outlive revocation, leaving the passport check in `authorizePublish` as the only gate); owner checks are limited to 3, then one a minute per merchant; the NervixPay id is held only by an approved passport.
4. **Moderation staffing and SLA** for photos, apps and creator assets.
5. **Second domain.** The assets origin (and Booth Apps later) needs a separate registrable domain and TLS; a Funnel hostname cannot provide one.
6. **Email provider for production sign-in.** Required before M3 (hard gate) and before any non-demo internet-facing deployment.
7. **Creator economics.** Platform fee, payout schedule, refund window and whether NervixPay supports payouts to creators.
8. **Refund policy for memberships**, including whether a refunded member's house closes immediately (proposed) or at period end.
9. **Paid generation budget.** Default none.

## Appendix A. Later (not scheduled)

These stay out of the plan until one merchant pays and M1-M9 are done. Each needs its own migration number from the README when it is scheduled.

- **M10 - Booth Apps, SDK, CLI and dev host.** Sandboxed iframe on a separate registrable domain (`a-<hash>.apps.<domainB>`, `sandbox="allow-scripts"` only, `connect-src 'none'`, no cookies), MessageChannel bridge with source and nonce checks, host-held capability tokens via `POST /app-sessions` and `POST /app-runtime/call`, `packages/app-sdk`, `app-cli`, `app-dev-host`, hostile-app E2E suite, trust tiers. Booth Apps get exactly the scopes in 7.2; anything redeemable still goes through Counter App rules, and agent tools registered by a Booth App return untrusted text only.
- **M11 marketplace: house and app templates with forks and license lineage** (`templates`, `template_forks`, `/market/templates`).
- **Q2 - Blender-baked lighting** (Cycles lightmaps per variant, Night Shift re-bake).
- **Q4 - Desktop shell** (Tauri 2), shipped only if it measurably beats the browser build; needs signing certificates.
- **Full M14** - NervixPay KYC as the default verifier, periodic re-proof.
- **Multi-instance infrastructure** - Postgres-backed rate counters and token revocation lists, only when a second API instance exists.

### Host page CSP (target, starting from `scripts/deploy/serve.mjs`)

Today's deployed policy (`contentSecurityPolicy` in `serve.mjs`) is the baseline; each later origin is added only when that milestone lands:

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: [https://assets.<domainB>]; font-src 'self' data:; media-src 'self' data: blob:;
connect-src 'self' blob: data: wss://<public-host> [https://assets.<domainB>]; worker-src 'self' blob:;
[frame-src https://*.apps.<domainB>;] object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

`'wasm-unsafe-eval'` (meshopt decoder) and `blob:` (GLB textures, workers) are required by the current client. Other headers from `securityHeaders`: `nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `COOP: same-origin`, `Permissions-Policy` denying camera, microphone, geolocation and payment. Bracketed parts are added with M7 (assets origin) and M10 (apps origin).
