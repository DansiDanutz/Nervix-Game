# Nervix World Platform Architecture (final)

Repo: `/Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-city-slice` (HEAD 3402b17). Paths below are relative to it. Migrations 001-019 exist; new migrations start at **020**.

## 0. How this architecture was chosen

Three proposals were scored 1-10 on five criteria.

| Proposal | Fit to code | Security | Uniqueness | Player/merchant delight | Incremental delivery | Total |
|---|---|---|---|---|---|---|
| A. Recipes, Counter Apps and the Night Shift | 9 | 8 | 10 | 7 | 9 | **43** |
| B. Trust-First Architecture | 8 | 10 | 6 | 5 | 8 | 37 |
| C. Player and Merchant Experience ("Walk in, Dress up, Set up shop") | 8 | 8 | 8 | 10 | 8 | 42 |

Reasons:
- **A wins as the base.** "Creators author recipes, the city bakes them" fits the existing whitelist validators, K1/K2/K3 manifests and Blender kit scripts best, and it explains why the world can improve every night without breaking anyone's house. Its two-tier apps (no-code Counter Apps, sandboxed Booth Apps) and per-house keep-yesterday rollback are the strongest ideas across all three.
- **B is the strongest on security** but turns `resolveLevel` async across every guard (high churn, and a missed `await` grants BUILD), and it reads like infrastructure rather than a world people want to visit. Grafted from B: host-held capability tokens, the quarantine/process-worker asset path, a separate registrable domain for apps and assets, browser-side hash checks, CSRF and security headers, non-2xx webhook responses, single webhook dispatcher by `orders.kind`, `resolveLevel` kept synchronous by preloading.
- **C has the best experience design.** Grafted from C: the construction site, the Deed flow with draft-before-verification, 60-second character creation on a curated palette, in-house Build Mode with snap points, the Morning Gazette and merchant build reports, diegetic discovery (Directory Board, `/h/:slug`, open-now glow), a route-classification test for public demo, and item-level fallback.

## 1. Vision: what makes Nervix World unique

Nervix World is a walkable city where every shop is a real merchant's house, every visitor has a character they made, and the city itself gets better every night.

What sets it apart:
1. **Recipes, not uploads.** Avatars, houses and apps are declarative, versioned, schema-validated specs. The server stores the recipe; the nightly Night Shift bakes it at house quality. When the kits improve, every house improves overnight with no action from the merchant. Free-form user worlds can't do this because their content is frozen geometry.
2. **A coherent city by construction.** Houses use only curated catalogue parts (Blender-generated and CC0), quantised transforms and server-enforced budgets. A district reads as one designed place and frame time stays predictable.
3. **Spatial apps inside the shop.** Apps attach to anchors (counter screen, shelf slot, NPC station), act on the world only through safe scene intents, and can register tools that the shopkeeper NPC offers in conversation, each confirmed by the visitor.
4. **Commerce always happens in the host.** Apps can only propose a purchase. The host's own confirm panel and the server's NervixPay flow complete it, so every shop has the same trusted checkout.
5. **The world visibly grows.** A paid membership puts scaffolding and a "Coming soon" sign on the chosen plot at once. Each morning the plaza Gazette lists new shops and new product models, and each merchant gets a build report with concrete suggestions.
6. **Paying unlocks tools, not authority.** Membership raises the access level only through a signed webhook. Editing a live house still requires a verified merchant record owned by the session user.
7. **Discovery that cannot be bought.** Ranking comes from server-side verified footfall and ratings from verified visitors only.

## 2. Roles and entitlements

### 2.1 Roles

| Role | How you get it | Level (`entitlement.mjs`) | Can do |
|---|---|---|---|
| **Visitor** | Opens the page, no account | `signed_out` | Walk the plaza, enter published houses, make a character locally (draft in memory and `localStorage`), read Gazette and Directory Board, use Counter Apps read-only |
| **Player** | Signs in with an emailed code | `explore` / `browse` (completed profile) | Save the character (`PUT /me/avatar`), chat, quests, follow shops, guestbook, rate after a verified visit, buy goods, use Booth Apps (as a per-app pseudonym), start membership checkout (`browse` only) |
| **Merchant member** | Active `merchant_membership` entitlement from the signed webhook | `build` | Hold a plot, edit **draft** house design, upload product photos, configure Counter Apps. With a **verified** merchant record: publish house, publish design, sell live listings, install apps |
| **Creator** | Merchant member whose merchant is verified, plus a `creator_trust` row | `build` + verified + trust tier | Author Booth App versions, submit for review, publish house/app templates to the marketplace. Trust tiers `new` (manual review), `established`, `trusted` (auto-approve patch versions with no scope or anchor change) |
| Admin | Seeded operator account | separate admin guard | Verify/suspend merchants, moderate media, review apps, roll back world builds |

Rules:
- `resolveLevel` stays the single level gate and stays **synchronous**: the session resolver preloads the user's active entitlement row (one indexed query) and attaches it to the user object, so no guard call site changes shape.
- Write authority stays in `house-authority.mjs`. Two new authorizers are added and mapped explicitly per route by a test:
  - `authorizeDraftEdit`: `build`, owner match, merchant `pending` or `verified`, not suspended.
  - `authorizePublish`: everything in `authorizeHouseEdit` (verified merchant, owner and merchant ids match) **plus** an active membership.
- The existing `authorizeHouseEdit` keeps its meaning for live-profile edits.

### 2.2 Membership lifecycle

```
browse player --POST /memberships/checkout--> order(kind=membership, server price) + world_payment_links(expected)
              <-- checkoutUrl only
NervixPay --payment.paid (signed)--> POST /webhooks/nervixpay
  tx: dedupe payment_events -> resolve via payment_link_id -> check amount/currency/network/is_test
      -> CAS order paid -> INSERT entitlements(merchant_membership, starts_at, ends_at, source_event_id)
      -> ensureMerchant(owner=order.user_id, status=pending) -> audit_events
user is now build: hold plot, construction site appears, draft design
admin (or later NervixPay KYC) verifies merchant -> publish
```

| State | Condition | Effect |
|---|---|---|
| **active** | `revoked_at IS NULL AND now() BETWEEN starts_at AND ends_at` | Level `build`. Draft edits; publish if verified |
| **renewal** | A new membership order paid while active or in grace | New entitlement row with `starts_at = max(now, previous ends_at)`. NervixPay has no subscription primitive today, so renewal is a re-purchase; reminder at T-7 and T-1 days in `/me/membership` and on the workspace |
| **grace** | `ends_at < now() <= ends_at + GRACE` (default 14 days, a business decision) | Level drops to `browse` at once, so edits stop. House stays published and read-only, with a "renew to keep your shop" note to the owner only. App tokens still mint for visitors |
| **lapsed** | After grace | Nightly job sets `properties.stage='closed'` ("closed for renovation"), unpublishes, audits. Designs, media, apps and plot binding are **kept**; plot hold is released after a further retention period (business decision) |
| **revoked** | Refund or chargeback event sets `revoked_at` | Immediate drop to `browse`, no grace, house goes `closed` on the next job run |
| **demo** | Local demo adapter | Writes `source='demo', is_test=true` through the same signed code path with a local test secret. `subscriptionState` ignores demo rows whenever `NERVIXPAY_MODE=live` |
| **public demo** | `public-demo.mjs` mode | Checkout, plot hold, publish, media upload, app submit routes are 403 via `PUBLIC_DEMO_DISABLED`. Panel shows "Membership is unavailable in the demo"; the guided merchant tour and a local-only Build Mode preview (no save) remain |

A redirect back from NervixPay is never proof of payment; the client polls `GET /me/membership`.

## 3. System architecture

```mermaid
flowchart LR
  subgraph Browser["Player browser"]
    Host["Host app (React + R3F)<br/>world.&lt;domainA&gt;"]
    Frame["Booth App iframe<br/>sandbox=allow-scripts<br/>a-&lt;hash&gt;.apps.&lt;domainB&gt;"]
    Host <-- "MessageChannel bridge<br/>(schema, scopes, nonce)" --> Frame
  end

  subgraph Server["Game server (node:http, server/)"]
    Routes["Route table + dispatch<br/>CSRF, headers, demo policy"]
    Auth["Sessions / resolveUser<br/>entitlement.mjs / house-authority.mjs"]
    Member["memberships + payments-webhook"]
    Design["house-design / avatar-spec validators"]
    Media["media upload + quarantine"]
    AppReg["app registry + app-runtime<br/>(capability tokens)"]
    Release["world release API"]
  end

  Worker["Process worker<br/>(child proc, no network)<br/>re-encode, EXIF strip, GLB checks"]
  DB[("Postgres<br/>entitlements, designs, media,<br/>apps, world_builds")]
  Quar[("Quarantine store<br/>private, never served")]
  Assets[("Content-addressed asset store<br/>assets.&lt;domainB&gt;/a/&lt;sha256&gt;")]
  AppOrigin["Apps origin server<br/>cookieless, strict CSP"]
  Pay["NervixPay"]

  subgraph Night["Night Shift (launchd, local / Mac mini via duo)"]
    Snap["snapshot (read-only role)"] --> San["sanitize"] --> Bl["Blender headless<br/>allowlisted ns_*.py"] --> Chk["checks"] --> Pub["publish / keep-yesterday"]
  end

  Host -- "cookie, JSON" --> Routes
  Routes --> Auth & Member & Design & Media & AppReg & Release
  Member <-- "server-only" --> Pay
  Pay -- "signed webhook" --> Member
  Media --> Quar --> Worker --> Assets
  AppReg --> AppOrigin
  Frame -. "bundle load" .-> AppOrigin
  Host -- "GLB/KTX2 (hash-checked)" --> Assets
  Server <--> DB
  Snap --> DB
  Pub --> Assets
  Pub --> DB
```

### Components

| Component | Location | Status |
|---|---|---|
| Game server | `server/src/` | Reused. New route modules: `memberships`, `plots`, `designs`, `media`, `apps`, `app-runtime`, `release`, `social`, `market` |
| Webhook dispatcher | `server/src/payments-webhook.mjs` (extracted from `routes/orders.mjs` `applyWebhook`) | New; one raw-body route, dispatch by `orders.kind` (`goods`, `membership`, `campaign`) |
| Membership logic | `server/src/membership.mjs` (pure: price, active, next state) | New |
| Validators | `server/src/avatar-spec.mjs`, `house-design.mjs`, `app-manifest.mjs`; schemas in `shared/contracts/*.schema.json` | New, same whitelist style as `validateHouseProfile` |
| Asset worker | `server/src/assets/process-worker.mjs` (child process, memory cap, no network, no DB creds) | New |
| Apps origin server | `scripts/deploy/apps-serve.mjs`, own port and **own registrable domain** | New |
| Asset store | `var/assets/<sha256>.<ext>`, served at `assets.<domainB>/a/<sha256>.<ext>` (locally a second port) | New; never in git, never in `app/public` |
| Quarantine store | `var/quarantine/` | New; never served |
| Night Shift | `pipeline/nightshift/*.mjs`, `blender/scripts/ns_*.py`, launchd template in `scripts/deploy/launchd/` | New |
| Creator toolchain | `packages/app-sdk/`, `packages/app-cli/`, `packages/app-dev-host/` | New |
| Client panels | `app/src/features/*`, registered in `features/registry.ts` | Reused registry |

## 4. Data model

All migrations are plain SQL in `BEGIN/COMMIT`, recorded in `db/migrations/README.md` and `nervix_deploy_migrations`. Composite `(merchant_id, owner_id)` FKs follow the 015/017 pattern on every merchant-owned table.

| Migration | Milestone | Tables / columns |
|---|---|---|
| `020_trust_fixes.sql` | M1 | `merchants.agent_config jsonb` (per-merchant agent config); `campaigns` gains `owner_id` with composite FK; ledger fix for 016 |
| `021_memberships.sql` | M3 | `membership_plans(id pk, name, price_minor int, currency, network, period_days int, active bool)`; `orders.kind text check in ('goods','membership','campaign') default 'goods'`, `orders.plan_id`; `payment_events` gains `order_id, payload_hash, received_at, signature_t` (`event_id` PK = dedupe); `entitlements` gains `kind`, `merchant_id`, `starts_at`, `ends_at`, `revoked_at`, `source text check in ('nervixpay','demo','admin_grant')`, `is_test bool`, `source_event_id unique`; index `(user_id, kind) where revoked_at is null`; `world_payment_links(payment_link_id pk, order_id, expected_minor, currency, network, is_test, created_at)` created and owned here |
| `022_merchant_onboarding.sql` | M3/M4 | `merchants.status text check in ('pending','verified','suspended')` (backfilled), `merchants.created_via`; `merchant_verifications(merchant_id, method, result, actor, at)`; `plot_holds(plot_id pk, user_id, merchant_id, expires_at)`; `properties.slug unique`, `properties.stage text check in ('construction','open','closed')`, `published_at`, `published_by`; plot source reconciled to `shared/contracts/house-plots.json` |
| `023_avatar_specs.sql` | M2 | `avatar_specs(hash pk, spec jsonb, spec_version int, created_at)`; `user_avatars.spec_hash` (legacy `preset` kept, read via `presetToSpec`) |
| `024_house_designs.sql` | M5 | `house_designs(id pk, property_id fk, version int, status text check in ('draft','published','archived'), schema_version int, spec jsonb, spec_hash, created_by, created_at, published_at, unique(property_id, version))`; partial unique indexes: one `draft` and one `published` per property; `properties.current_design_id`; backfill of today's hash-picked variant as v1 |
| `025_catalog_parts.sql` | M6 | `catalog_parts(part_id pk, kit, kind check in ('furniture','decor','fixture','facade_trim','facade_skin'), glb_sha256, tri_count, bounds jsonb, license, provenance jsonb, district_styles text[], active)` seeded from the K4 kit manifest |
| `026_product_media.sql` | M7 | `assets(id pk, owner_merchant_id, owner_id, kind check in ('photo','glb','texture','card'), source check in ('merchant','template','pipeline','cc0'), sha256_raw, sha256_out, width, height, bytes, status check in ('quarantined','processing','pending_review','approved','rejected','taken_down'), reject_reason, metrics jsonb, license, provenance jsonb, created_at)`; `listing_assets(listing_kind, listing_id, asset_id, role check in ('photo','model'), primary bool)`; `asset_quotas(merchant_id pk, bytes_used, bytes_limit, uploads_today)`; `moderation_cases(id, subject_kind, subject_id, classifier jsonb, decision, reviewer, at)`; view `listings_unified` over `products` and `builder_offerings` |
| `027_world_builds.sql` | M8 | `world_builds(build_id pk, snapshot_sha, status check in ('running','passed','failed','partial','published','superseded'), manifest jsonb, manifest_hash, checks jsonb, trigger check in ('nightly','manual'), paid_generation bool default false, approved_by, started_at, finished_at, check (not paid_generation or approved_by is not null))`; `build_items(build_id, property_id, item_kind, input_sha, output_sha, status check in ('passed','failed','kept_previous'), check_report jsonb)`; `world_release(id smallint pk check (id=1), current_build_id, previous_build_id, switched_at, switched_by)`; `asset_objects(sha256 pk, bytes, mime, license, provenance jsonb)`; role `nervix_pipeline` with SELECT on `v_ns_houses`, `v_ns_listings`, `v_ns_designs` only and INSERT on `world_builds`, `build_items` |
| `028_apps.sql` | M9/M10 | `apps(app_id pk, owner_merchant_id, owner_id, slug unique, tier check in ('counter','booth'), suspended_at)`; `app_versions(app_version_id pk, app_id, semver, manifest jsonb, manifest_hash, bundle_sha256, bundle_bytes, scopes text[], review_status check in ('draft','submitted','checks_passed','approved','rejected','revoked'), checks jsonb, reviewer_id, review_notes, submitted_at, approved_at, unique(app_id, semver))`; `app_installs(install_id pk, property_id, app_version_id, anchor_id, config jsonb, pinned bool, unique(property_id, anchor_id))`; `app_kv(app_id, property_id, scope check in ('shop','visitor'), subject, key, value jsonb, bytes, pk(...))`; `app_rate_counters(key pk, window_start, count)`; `app_token_revocations(jti pk, exp)`; `creator_trust(merchant_id pk, tier, strikes, updated_by)` |
| `029_social_market.sql` | M11 | `shop_follows`, `guestbook_entries`, `shop_events`, `house_visit_daily(property_id, day, visits, unique_visitors, dwell_s, listing_clicks jsonb)` (no user ids), `verified_visits(property_id, visitor_pseudonym, day, dwell_s)`, `house_ratings(property_id, visitor_pseudonym, stars, unique(...))`, `templates`, `template_forks` |

## 5. APIs

Conventions: identity only from `resolveUser`; every write audits; JSON-only writes (415 otherwise) with a same-origin `Origin`/`Sec-Fetch-Site` check unless a bearer token is used; every route is classified in `public-demo-policy.mjs` (a test enumerates the route table and fails on any unclassified route).

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/memberships/plans` | public | Plans and server prices |
| GET | `/me/membership` | session | `{status, endsAt, graceEndsAt, source}` display only |
| POST | `/memberships/checkout` | `browse` + completed profile; demo-disabled | Create membership order and NervixPay link; returns `{checkoutUrl}` |
| POST | `/webhooks/nervixpay` | HMAC over raw body | Single dispatcher by `orders.kind`; non-2xx on bad signature or transient error; `200 {duplicate:true}` on redelivery |
| GET | `/plots/available` | public | Free plots joined with manifest plots |
| POST / DELETE | `/plots/:plotId/hold` | `build`; demo-disabled | 48 h row-locked hold, then `allocateHouse` |
| POST | `/merchants` | `build` | Explicit merchant creation if the webhook did not create one (idempotent) |
| POST | `/admin/merchants/:id/verify` | admin | Existing; writes `merchant_verifications` |
| GET | `/houses/:id/design` | public (published) / owner (`?draft=1`) | Read design |
| PUT | `/houses/:id/design/draft` | `authorizeDraftEdit` | Save draft with `baseVersion` CAS (409 on stale) |
| POST | `/houses/:id/design/publish` | `authorizePublish` | Snapshot draft into a published version |
| POST | `/houses/:id/design/restore/:version` | `authorizePublish` | Restore one of the last 10 published versions |
| POST | `/houses/:id/publish`, `/unpublish` | `authorizePublish`; demo-disabled | Open or close the shop |
| GET | `/houses/:id/report` | owner | Night Shift build report |
| GET | `/catalog/parts` | public | Placeable parts and facade skins |
| GET / PUT | `/me/avatar` | session | Accepts `{spec}`; legacy `{preset}` mapped |
| GET | `/avatars/:hash` | public, immutable cache | Resolve spec by hash for remote avatars |
| POST | `/listings/:listingId/assets` | `authorizeDraftEdit` on owning house; demo-disabled | Raw-body photo upload (8 MB cap) into quarantine |
| GET | `/assets/:id` | owner | Status and reject reason |
| POST | `/admin/assets/:id/{approve,reject,takedown}` | admin | Moderation |
| GET | `/world/houses` | public | Adds `slug, stage, variantId, designRef, openNow, visitors, hasApp` |
| GET | `/world/houses/:slug` | public | Deep link `/h/:slug` |
| GET | `/world/release` | public, 60 s cache | `{buildId, manifestHash, assets{key: sha256}, houses{propertyId: {designVersion, assets}}}` |
| POST | `/admin/world/rollback` | admin | Swap `world_release` pointer back |
| GET | `/world/gazette`, `/world/search?q=`, `/world/discover` | public | Gazette, trigram search, footfall ranking |
| GET | `/apps/templates` | public | First-party Counter App templates |
| POST | `/apps` | verified merchant + membership | Create app |
| POST | `/apps/:id/versions` | app owner; demo-disabled | Manifest (+ bundle zip for booth tier) |
| POST | `/apps/:id/versions/:v/submit` | app owner; demo-disabled | Run checks, enter review |
| POST | `/admin/apps/:id/versions/:v/{approve,reject,revoke}`, `/admin/apps/:id/suspend` | admin | Review and kill switch |
| PUT | `/houses/:id/apps/:anchorId` | `authorizePublish` | Install/pin an approved version with config |
| GET | `/world/apps/:propertyId` | public | Published installs only |
| POST | `/app-sessions` | session (host only) | Mint 10-min capability token held by the host bridge |
| POST | `/app-runtime/call` | capability token only (cookie ignored) | Scope-checked app call `{installId, method, args}` |
| POST | `/campaigns`, `/campaigns/:id/{pause,cancel}` | `requireMerchantOwner` | Fixed in M1 |
| POST | `/campaigns/:id/pay` | 403 until M3 | Paid only via webhook dispatcher |
| POST | `/shops/:id/follow`, `/houses/:id/guestbook`, `/houses/:id/rating`, `/houses/:id/events` | session / owner | Social, M11 |
| POST | `/market/templates`, `/market/templates/:id/fork` | creator | Marketplace, M11 |

## 6. Client modules (`app/src`)

**Character creator** (`features/characterCreator/`: `CharacterCreator.tsx`, `model.ts` pure reducer)
- Floating "Make your character" card for every visitor; 6 starter looks (today's presets as AvatarSpecs).
- Tabs: Body (2 builds x 3 heights), Colours (slot colours from a curated palette contract, no free hex), Outfit (K1 part toggles, accessories).
- Preview: offscreen `<SkinnedAvatar>` canvas; changes also apply to the in-world avatar immediately.
- Guest draft in memory plus `localStorage` (try/catch); saved with `PUT /me/avatar {spec}` on sign-in.
- `world3d/k1Dress.ts` gains `dressFromSpec` (reuses `recolourer`); `world/remoteCrowd.ts` carries `specHash`; specs fetched and cached by hash. Replaces `ui/AvatarPicker.tsx` through the registry. NPCs keep hash-spread presets.

**House editor: Deed wizard and Build Mode**
- `features/membershipPanel.tsx`, `net/api/membership.ts`: plans, state, opens the server checkout URL; never reuses `payDemo`.
- `features/deedWizard/`: plan, plot picker (in-world map from `runtime_layout.plots` + `/plots/available`), five setup steps writing to the draft design: name and category, exterior style, interior preset, stock shelves (with photo upload), optional Counter App.
- `features/buildMode/`: `buildModel.ts` (pure reducer with immutable undo/redo), `snapPoints.ts` (K2 template anchors + floor grid), `BuildOverlay.tsx`, `budget.ts` (placements and triangle meter), preview-as-visitor, publish, restore.
- `world/houseDesign.ts`: strict parser mirroring `shared/contracts/house-design.schema.json`.
- `world/interiorThemes.ts`: `decor.theme` drives floor, wall and light presets (fixes "theme saves but does nothing").
- `scene/InteriorRoom.tsx`: `ROOM_FRAME`, colours, lights and `ROOM_SIZE_CLASS` come from template + plot size class + design.
- `world3d/MerchantHouse.tsx`: variant from `design.exterior.variantId`; `selectVariant` only as default; construction scaffold for `stage:'construction'`; window glow when `openNow`.
- `ui/HouseEditor.tsx` stays the profile text form.

**Product displays** (`world3d/ProductDisplays.tsx`)
- Per-listing GLB (`card` or `model`) from the current release when present; lazy load by distance with an LRU cache and at most 8 unique product GLBs per room; instanced category mesh as fallback.
- Before Night Shift exists (M7), an approved photo is shown as a framed card texture.
- Real name and price labels; "demo" badge only in demo mode.

**Release loader** (`world/release.ts`)
- Fetches `/world/release`; resolves every asset URL to `assets.<domainB>/a/<sha256>.<ext>`; verifies sha256 with SubtleCrypto and refuses mismatches; falls back to bundled K2/K3 kits on any failure. Adds KTX2 and meshopt decoders to `useGLTF`.

**App host** (`features/appHost/`)
- `CounterApp.tsx`: renders tier-0 widgets natively from the manifest (`menu`, `booking`, `loyalty`, `quiz`, `poll`, `faq`, `gallery`).
- `AppFrame.tsx`: `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" allow="" src="https://a-<hash>.apps.<domainB>/index.html#nonce=...">`, docked in `ui/InteriorPanelHost.tsx` or presented on an "app screen" anchor via the app's own `screen.present(bitmap)`. Never `allow-same-origin`, `allow-popups`, `allow-forms`, `allow-top-navigation`. At most one live Booth iframe per visitor.
- `bridge.ts`: checks `event.source === frame.contentWindow` and the nonce (sandboxed origins report `"null"`), then transfers a dedicated MessageChannel port; every message validated against `shared/contracts/app-bridge.schema.json`, 32 KB cap, per-method rate limit, methods limited to granted scopes; relays to `/app-runtime/call` with the host-held capability token.
- `intents.ts`: highlight slot, open product card, NPC emote, toast.
- `purchaseGate.tsx`: `cart.propose` opens the host `ui/CheckoutPanel.tsx` with the server price; the app receives only `{status:'confirmed'|'cancelled'}`.
- `window.__nervix*` hooks stay behind `import.meta.env.DEV`.

**Discovery and social** (`features/discovery/`): `DirectoryBoard.tsx` (diegetic CanvasTexture board with a DOM mirror), `Wayfinder.tsx` breadcrumbs, `deepLink.ts` (`/h/:slug`), `features/gazette.tsx`, `features/buildReport.tsx`.

## 7. Creator App SDK and sandbox

### 7.1 Origin isolation
- **Separate registrable domain** (`<domainB>`, not a subdomain of the world domain), so SameSite cookies never flow. Each approved version is served from `a-<bundle_sha256-prefix>.apps.<domainB>` (locally a separate port, e.g. 28812).
- Apps origin server serves only content of approved, non-revoked bundle hashes; read-only lookup of approved hashes; no session code; never sends `Set-Cookie`.
- Apps origin headers: `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://assets.<domainB>; font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors https://world.<domainA>`, `Permissions-Policy` denying camera, microphone, geolocation, payment, usb, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`.
- Host page CSP: `default-src 'self'; script-src 'self'; connect-src 'self' wss://world.<domainA> https://assets.<domainB>; img-src 'self' blob: data: https://assets.<domainB>; frame-src https://*.apps.<domainB>; frame-ancestors 'none'; object-src 'none'; base-uri 'none'`, plus `COOP: same-origin`, `nosniff`, `Referrer-Policy: strict-origin`.

### 7.2 Capabilities (bridge scopes v1)

| Scope | SDK call | Grants |
|---|---|---|
| `house.read` | `nx.house.read()` | Public profile, theme, accent of this house |
| `catalog.read` | `nx.catalog.list()` | This merchant's active published listings |
| `cart.propose` | `nx.cart.propose(lines)` | Host confirm UI, server pricing; returns status only |
| `storage.shop` | `nx.storage.shop.get/set` | Per app per house KV, 256 KB |
| `storage.visitor` | `nx.storage.visitor.get/set` | KV keyed by pseudonym, 16 KB per visitor |
| `visitor.pseudonym` | `nx.visitor.pseudonym()` | `HMAC(APP_PSEUDONYM_SECRET, appId|userId)`; display name only if `/me/privacy` allows |
| `presence.count` | `nx.events.subscribe('presence.count')` | Aggregate room count |
| `scene.intent` | `nx.scene.highlightSlot(n)` etc. | Safe scene actions |
| `agent.tool` | `nx.agent.registerTool(name, schema, handler)` | Tools the shopkeeper may offer; each run confirmed through `api.confirm`; per-install allow-list |
| `ui` | `nx.ui.toast()`, `nx.ui.resize(h)` | Host UI chrome |

Permanently out of scope: arbitrary fetch, raw user ids, emails, sessions, payment URLs, other merchants' data, DEV hooks. A new scope needs a security review, a schema bump and a new hostile-app test.

**Capability token**: minted by `POST /app-sessions` (host, cookie), HMAC-signed `{appVersionId, installId, propertyId, merchantId, sub: pseudonym, scopes = manifest ∩ granted, aud:'app-runtime', jti, exp: 10 min}`. Held only in host memory; never sent to the iframe. `/app-runtime/call` ignores cookies, rechecks install published, version approved and not revoked, app not suspended, scope, schema, and Postgres-backed rate limits.

### 7.3 Manifest format (`nervix-app.json`)

```json
{
  "schema": 1,
  "id": "loyalty-stamps",
  "name": "Loyalty Stamps",
  "semver": "1.2.0",
  "tier": "booth",
  "entry": "index.html",
  "anchors": ["counter_screen", "panel"],
  "scopes": ["house.read", "storage.visitor", "visitor.pseudonym", "scene.intent", "agent.tool", "ui"],
  "configSchema": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "stampsForReward": { "type": "integer", "minimum": 3, "maximum": 20 },
      "rewardText": { "type": "string", "maxLength": 80 }
    },
    "required": ["stampsForReward", "rewardText"]
  },
  "agentTools": [
    { "name": "add_stamp", "description": "Give the visitor one stamp", "input": { "type": "object", "properties": {}, "additionalProperties": false } }
  ],
  "csp_connect": [],
  "license": "nervix-standard"
}
```

A Counter App manifest has `"tier": "counter"`, no `entry`, and a `widgets` array (`[{"kind":"menu","source":"catalog"}]`) instead of code.

### 7.4 Review and publishing
1. `nervix-app validate` and `pack` locally (deterministic tarball + sha256). `nervix-app dev` runs `packages/app-dev-host` with the real bridge, fixture data and the same CSP on a second localhost port.
2. `nervix-app submit` with a short-lived `apps.write` token for one merchant, minted in the web UI and kept in the OS keychain or a one-command env var.
3. Server checks: zip ≤ 2 MB, path-traversal guard, no symlinks, file-type allowlist (html, js, css, png, webp, woff2, json, wasm), no external URLs in HTML/JS/CSS, entry exists, manifest schema, scopes and anchors valid, `csp_connect` empty in v1, heuristic `eval`/`new Function` scan (advisory; the sandbox is the real boundary). Result `checks_passed`.
4. Review by trust tier: `new` manual review; `established` manual for scope changes only; `trusted` auto-approves patch versions with no scope or anchor change. Rejections and revocations add strikes and can demote.
5. Approved version published to the apps origin by hash; owner installs and pins it per anchor; rollback re-pins the previous version; `revoke` or `suspend` unmounts everywhere within one request (token mint 403, host refuses mount).

### 7.5 Quotas
- Per merchant: 5 apps, 20 versions per app per day, 10 submissions per day.
- Storage: 256 KB shop KV per app per house, 16 KB per visitor, 10 MB total per app.
- Runtime: 30 calls/s per install, 5 calls/s per visitor per install (Postgres counters, work across instances).
- `cart.propose`: 10 per visitor per hour per install; per-app spend and refund-ratio signals to the admin queue.

## 8. Asset pipeline and the nightly self-improving world job

### 8.1 Inputs
- **Product template kit**: K3 category meshes plus card templates (framed card, labelled box, bottle, plate, garment on hanger, device stand, plinth), ≤ 3k triangles and one 512² texture per card, ≤ 12k triangles and ≤ 2 materials per model.
- **Merchant photos**: uploaded to quarantine, processed by the isolated worker (magic bytes for JPEG/PNG/WebP only, pixel-count cap against decompression bombs, re-encode with sharp, EXIF/GPS stripped, longest side ≤ 2048), then `pending_review`; admin (and optionally a local open-weight classifier plus perceptual-hash blocklist) approves. Merchant GLB upload is deferred; v1 allows photos only.
- **Building textures**: procedural numpy textures in the `arrival_tex_r2.py` style seeded from `property_id`, and Poly Haven CC0 textures from a pinned, hash-verified local mirror (`pipeline/nightshift/cc0-lock.json`) with license and provenance in `asset_objects`.
- **Parts**: K4 catalogue (`blender/scripts/k4_*.py`) for furniture, decor, fixtures, facade trims and skins.

### 8.2 Night Shift stages (`pipeline/nightshift/run.mjs`, launchd 03:30)
1. **Preflight**: local disk guard (offload to Mac mini via `duo` if it holds), single-run lock, timeout, sha256 of `blender/scenes/nervix_city_district_01.blend` recorded (guard from `arrival_bake.py:229-261`), script allowlist (`pipeline/nightshift/allowlist.json`: `ns_*.py`, `k2_*`, `k3_*`, `k4_*`, validators; explicitly refuses `edit_building.py`, `build_district.py`, and any script calling `save_as_mainfile` on the district path).
2. **Snapshot**: `nervix_pipeline` role reads `v_ns_houses`, `v_ns_listings`, `v_ns_designs` (published or construction-stage, verified or pending merchants, approved assets only; no emails, users or payments). Everything keyed by `property_id`. Per-property sha: unchanged properties reuse yesterday's outputs; an unchanged whole snapshot stops early.
3. **Sanitize**: approved photos re-decoded by Pillow (`python3 -I`, temp dir, no network) to 1024 px sRGB PNG. Only sanitized files reach Blender.
4. **Generate** (`blender -b --factory-startup` per job, JSON job spec, ids validated `^[a-z0-9_-]{1,64}$`, merchant strings never become Python identifiers or node names, temp `.blend` never saved to the repo, images never packed):
   - `ns_product_cards.py` / `ns_product_from_template.py`: template + photo decal/label UV + palette tint, one GLB per listing named by sha256.
   - `ns_facade_skins.py`: facade, trim, awning texture sets per property; identity never baked (sign stays runtime).
   - `ns_bake_house.py`: exterior and interior from the HouseDesign recipe using K2 variants and catalogue parts; AO reused per variant (no nightly Cycles bake by default).
   - Optional KTX2/meshopt via gltf-transform when available locally.
5. **Checks** (per item and global): glTF-Validator zero errors; triangle, material, texture-size, power-of-two budgets (`shared/contracts/asset-budgets.json`); UVs present; slot fit (reuse `k3_validate_product_kit.py`); bounding box within plot; per-house ≤ 4 MB, per-product ≤ 600 KB, release ≤ 60 MB; SSIM of a render against its template within tolerance (reuse `scripts/compare_a01.py`); provenance (every texture input sha is that property's approved asset, a CC0 lock entry, or procedural); district `.blend` sha unchanged; Playwright GPU smoke with N houses for frame time and draw calls.
6. **Publish or keep yesterday's**: passing outputs copied to the content-addressed store; manifest merges per item (new if passed, otherwise `kept_previous`); if any global check fails the build is `failed` and `world_release` is unchanged; otherwise one transaction sets `previous = current, current = new`. Last 7 builds kept. Admin rollback swaps the pointer without taking the demo offline. Takedown of an asset triggers an immediate rebuild for that property.
7. **Report**: `var/nightshift/<date>/report.html`, an `audit_events` row, per-merchant build reports, the Gazette, and a Telegram alert through the fleet bridge after 2 consecutive failed nights.

### 8.3 Paid generation
Absent from the nightly code path. `pipeline/manual/` only, run from an interactive TTY with `--initiated-by=david --budget=<n>`; such builds set `paid_generation=true, approved_by`. Open-weight local models are opt-in by config.

## 9. Security and trust

| # | Threat | Asset at risk | Mitigation | Test that proves it |
|---|---|---|---|---|
| T1 | Unauthenticated campaign writes, self-asserted `verified:true` | Ads, money | M1: `requireMerchantOwner`, server price, pay only via webhook | Unit: non-owner 403, `{verified:true}` 403 |
| T2 | Merchant A's agent config leaks to all houses | Agent behaviour | M1: per-merchant `agent_config`, frozen default | Unit: A's PATCH leaves B on default |
| T3 | User-row spoofing via `POST /session body.userId` | Identity | M1: refused outside test | Unit: no row created |
| T4 | Account takeover via `devCode` on an internet-facing host | Accounts | M1: startup refuses non-demo, non-test, non-loopback without email provider | Unit: startup throws |
| T5 | CSRF through future form or GET writes | Session actions | M1: JSON-only writes (415), same-origin check; SameSite=Lax kept | Unit: form-encoded POST 415, foreign Origin 403 |
| T6 | Forged or replayed webhook, underpayment, wrong order | Membership, orders | HMAC + 300 s window, durable `payment_events` dedupe, registry lookup by `payment_link_id`, amount/currency/network/is_test check, CAS, non-2xx on failure | Unit: stale/invalid 401, duplicate one grant, mismatch no grant |
| T7 | Payment treated as edit authority | Other merchants' houses | `authorizePublish` needs verified merchant + owner match; `authorizeDraftEdit` never mapped to live routes | Unit: payment without verification cannot publish; route-to-authorizer map test |
| T8 | Demo entitlements honoured in live mode | Revenue | `source='demo'` ignored when `NERVIXPAY_MODE=live` | Unit |
| T9 | Public demo exposes money or creator routes | Demo integrity | `PUBLIC_DEMO_DISABLED` + test that every route is classified | Unit: unclassified route fails test |
| T10 | Creator code reads cookies, DOM, host APIs | Sessions, user data | Separate registrable domain, `sandbox="allow-scripts"`, `connect-src 'none'`, no cookies, host-held tokens | E2E hostile-app suite (cookie, parent DOM, fetch, beacon, top nav, popup, localStorage, `__nervix*`) |
| T11 | Confused deputy through the bridge | Other apps/merchants | Source + nonce + MessageChannel, schema + size cap, scopes checked on host and server, token bound to install/property | Unit: wrong source dropped; token for house A cannot read B |
| T12 | App fakes a checkout or auto-confirms | Buyer money | Purchase UI drawn by host only; server prices; app gets status only | E2E: `cart.propose` + auto-confirm attempt fails |
| T13 | Cross-app tracking of players | Privacy | Per-app HMAC pseudonym; display name only if privacy allows | Unit: pseudonyms differ per app |
| T14 | Malicious image or GLB exploits decoders | Server, Blender host | Quarantine, isolated worker (no network, memory cap), re-encode, pinned deps, fuzz fixtures; Pillow re-encode before Blender | Unit: polyglot, bomb, mismatched magic rejected |
| T15 | Offensive or infringing merchant photos | Brand, legal | Manual approval queue first, reject reasons, takedown with immediate rebuild | E2E: rejected asset never served |
| T16 | Wrong merchant's photo on a house | Trust | Snapshot keyed by `property_id`; provenance check | Unit: cross-merchant texture fails provenance |
| T17 | Night Shift saves the district `.blend` | Source scene | Allowlist + sha before/after | Unit: allowlist refuses `edit_building.py`, sha unchanged |
| T18 | Bad nightly build breaks the city | Availability | Per-item `kept_previous`, global gate, atomic pointer, client hash check and kit fallback | E2E: injected failure keeps yesterday's |
| T19 | Paid generation runs unattended | Money | Not in nightly path; TTY + `--initiated-by=david` + budget | Unit: rejected without TTY |
| T20 | Secrets leak (pseudonym secret, NervixPay tokens, pipeline creds) | Everything | Server/launchd env only; added to `public-demo.mjs FORBIDDEN_ENV` (incl. `NERVIXPAY_BASE_URL`); logs carry event id and code only | Unit: public demo refuses with forbidden env set |
| T21 | Abuse across multiple instances | Rate limits | Postgres-backed counters for app runtime, uploads, checkout | Unit on counter store |
| T22 | Performance DoS from user content | Frame rate | Server budgets per design, per-asset limits, lazy load, one Booth iframe, frame-time E2E gates | E2E perf probe with N houses |

## 10. Milestone plan

Sizes: S ≤ 1 session, M 2-3 sessions, L 4-6 sessions. Every milestone keeps the existing Playwright suite green (63 passed, 3 skipped baseline) and adds its own tests.

### M1 - Platform safety baseline (S, one session, shippable)
**Scope** (no new features; closes the holes every later milestone would inherit):
1. `server/src/routes/campaigns.mjs`: create, pause and cancel require `requireMerchantOwner` on `merchantId`; price taken from `ad_placements` on the server; `POST /campaigns/:id/pay` no longer honours `verified:true` from the body and returns 403 until the webhook path lands in M3. Migration `020_trust_fixes.sql` adds `campaigns.owner_id` (composite FK) and `merchants.agent_config jsonb`.
2. `routes/merchants.mjs:60`: `PATCH /merchants/:id/agent` writes `merchants.agent_config` for that merchant only, never the process-wide `db.agent.config`; `routes/agent.mjs:127` falls back to a frozen constant default.
3. `GET /merchants/:merchantId/products` applies the same visibility rule as `/businesses/:id/catalog` (published, verified, not suspended) unless the caller is the owner; strangers get 404.
4. `POST /session` outside public demo refuses `body.userId` unless `NODE_ENV=test` (400, no `ensureUser`).
5. `server/src/index.mjs`: refuse to start when not in public demo, not in test, no email provider configured, and the listener is not loopback (closes the `devCode` takeover).
6. `routes/dispatch.mjs`: writes require `Content-Type: application/json` (415 otherwise; the raw-body webhook route excepted) and a same-origin `Origin`/`Sec-Fetch-Site` when cookie-authenticated (403 otherwise), reusing the allow-list from `presence-origin.mjs`; add `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin` on all responses.
7. A test that enumerates the route table and requires every write route to be explicitly classified (disabled or allowed) in `public-demo-policy.mjs`; add `NERVIXPAY_BASE_URL` to `FORBIDDEN_ENV`.
8. Housekeeping: fix the migrations README ledger entry for 016 (`016_conversations_per_user.sql` exists), refresh the stale "NOT MOUNTED" header comment in `app/src/world3d/MerchantHouse.tsx`.

**Acceptance tests**
- Unit (`server/test/`, node:test): anonymous campaign write 401; non-owner campaign create/pause/cancel 403; `pay` with `{verified:true}` 403; after merchant A sets its agent config, merchant B's property still gets the default; products route returns 404 to strangers for suspended, unverified and unpublished merchants and full list to the owner; `POST /session` with `userId` creates no user row outside test; startup throws in a non-demo, non-test, non-loopback config without email; form-encoded POST 415; cross-origin cookie POST 403; route classification test passes and fails when a fake unclassified write route is added; public demo still refuses with `NERVIXPAY_BASE_URL` set.
- E2E (Playwright): existing suite stays green; new `e2e/campaign-auth.spec.ts` shows AdsPanel actions fail for a non-owner; public-demo startup still passes `public-demo-policy` route validation and all campaign writes return 403.

**Size**: S (about 8 small server edits, one migration, ~15 unit tests, one E2E spec).

### M2 - Character in under 60 seconds (M)
Scope: migration 023; `shared/contracts/avatar-spec.schema.json` + curated palette contract; `server/src/avatar-spec.mjs` validator with `presetToSpec`; `GET /avatars/:hash`; presence carries `specHash`; `dressFromSpec`; `features/characterCreator/` with preview, 3 tabs, randomise, guest draft, persist on sign-in; replaces `AvatarPicker`. Open to every player; no membership.
Acceptance: unit rejects unknown parts/slots, off-palette colours, oversized arrays; preset round-trip; stable hash; reducer immutable. E2E: guest reaches a finished custom character within 60 s of scripted interaction (timer asserted); look persists after sign-in and reload; a second context sees the same remote avatar; malformed PUT 400.

### M3 - Merchant membership entitlement (M)
Scope: migrations 021 and the merchant status part of 022; `membership.mjs`, `payments-webhook.mjs` dispatcher; `subscriptionState` reads the preloaded entitlement (sync `resolveLevel` preserved); checkout, `/me/membership`; webhook creates pending merchant; grace/lapse job; campaign pay wired to the dispatcher; local demo adapter; public-demo entries; `features/membershipPanel.tsx`.
Acceptance: unit invalid/stale signature 401; duplicate event exactly one entitlement and `{duplicate:true}`; amount/currency/network/is_test mismatch no grant; refund sets `revoked_at` and level drops to `browse`; expiry and grace transitions; demo rows ignored in live mode; payment without verification cannot publish; public demo checkout 403. E2E (demo adapter): buy, panel shows Active only after the signed webhook; public-demo panel says unavailable and makes no checkout call. Live mode stays off until a NervixPay test-mode round trip confirms `payment_link_id` semantics.

### M4 - Deed flow: plot hold, construction site, publish (M)
Scope: rest of 022 (plot holds, slug, stage) with plot sources reconciled to the contract; `routes/plots.mjs`; `authorizeDraftEdit` / `authorizePublish`; `POST /houses/:id/publish|unpublish`; scaffold overlay and "Coming soon" sign; `features/deedWizard`; admin verification queue; `/world/houses` adds slug and stage; `/h/:slug`.
Acceptance: unit concurrent holds yield one winner; expired hold frees plot; pending merchant can hold and draft but not publish; verified merchant without membership cannot publish; other user's publish 403; route-to-authorizer map test. E2E: member holds a plot, second context sees scaffold, admin verifies, owner publishes, second context enters the open shop.

### M5 - HouseDesign v1 and honest houses (M)
Scope: migration 024 and backfill; `house-design.schema.json` v1 (exterior variant, palette, facade skin id, interior theme, lighting); draft/publish/restore with `baseVersion`; `interiorThemes.ts`; `InteriorRoom` from template + design; `MerchantHouse` from stored variant; HouseEditor variant picker and theme preview.
Acceptance: unit validator rejects unknown ids, URLs, extra keys; stale baseVersion 409; backfill idempotent; changing the K2 pool does not change stored houses. E2E: owner switches cafe to gallery and publishes; a visitor sees new interior materials (pixel probe) and the new exterior variant.

### M6 - Build Mode with catalogue parts (L)
Scope: K4 parts kit scripts and validator; migration 025; schema adds `interior.placements` (anchor or grid cell, rot90, scaleStep), floor and wall materials; server budgets (≤ 40 placements, triangle cap, district style); `features/buildMode` (snap points, palette drawer, undo/redo, budget meter, preview as visitor); `HouseFromDesign` instanced rendering.
Acceptance: unit off-grid, unknown part, over-budget, wrong district rejected; client and server validators agree on a shared corpus; kit validator CHECK lines. E2E: owner places 5 parts and publishes, visitor sees them; restore N-1; draw-call budget holds at 40 placements; non-owner 403 and no editor UI.

### M7 - Product photos and asset quarantine (M)
Scope: migration 026; upload to quarantine; isolated process worker; asset quotas; admin moderation queue in `ui/AdminPanel.tsx`; assets origin serving approved outputs by hash; runtime photo cards on shelves; real labels; "needs photo" hint.
Acceptance: unit polyglot, bomb, mismatched magic, oversize rejected; GPS EXIF absent; pending/rejected never served; quota enforced; merchant A cannot attach to B's listing. E2E: owner uploads, admin approves, visitor sees the card; rejected reason visible to owner only.

### M8 - Night Shift v1 with keep-yesterday (L)
Scope: migration 027; `pipeline/nightshift/` (preflight, snapshot role and views, sanitize, `ns_product_cards.py`, `ns_facade_skins.py`, checks, content-addressed publish, atomic release swap, item fallback, 7 builds retained, reports, Gazette v1, launchd template); `GET /world/release`, admin rollback; `world/release.ts` with hash check and kit fallback.
Acceptance: unit allowlist refuses the two district-saving scripts; district sha unchanged after a run; snapshot scoping with two merchants; provenance fails a foreign texture; injected house failure gets `kept_previous` while others advance; global failure leaves `world_release` unchanged; paid flag rejected without TTY; no-change snapshot stops early. E2E: client loads the new buildId; admin rollback restores previous; hash mismatch falls back without a blank world; frame-time budget with 14 houses.

### M9 - Counter Apps with registry and review (M)
Scope: migration 028 (counter tier only); `app-manifest.schema.json`; registry routes, install/pin/rollback per anchor; the 3 hardcoded `apps.mjs` apps become seeded first-party counter apps; `CounterApp.tsx`; app-screen anchor in Build Mode.
Acceptance: unit unknown widget/scope/anchor rejected; semver must increase; unapproved or revoked version cannot be installed and unmounts; config validated; composite FK blocks foreign merchant. E2E: owner installs a menu at the counter, visitor uses it; upgrade then roll back; public demo shows only seeded apps and submission returns 403.

### M10 - Booth Apps, SDK, CLI and dev host (L)
Scope: apps origin server on the separate domain; bundle upload and checks; `/app-sessions`, `/app-runtime/call`; `AppFrame`, `bridge`, `intents`, `purchaseGate`; host CSP; `packages/app-sdk`, `app-cli`, `app-dev-host`; agent tools via `api.confirm`; reference loyalty and quiz booth apps; trust tiers.
Acceptance: unit bridge drops wrong source/nonce/scope; runtime rejects revoked, foreign property, over-rate; pseudonyms per app; KV quotas; deterministic pack. E2E hostile-app suite (all attempts in T10-T12 fail, no request leaves the iframe); happy path: stamp collected, shopkeeper offers the tool and visitor confirms, `cart.propose` opens host checkout.

### M11 - Social presence, discovery and marketplace (L)
Scope: migration 029; follows, guestbook, shop events with door VFX, emotes; `house_visit_daily` and `verified_visits` from presence (server-side); ratings after verified visit; `/world/discover`, Directory Board tabs, search, Wayfinder; templates and forks with license lineage; discovery quests; "new this week" street in Gazette.
Acceptance: unit guestbook moderated and 1/day; aggregates contain no user ids; rating without verified visit 403; ranking deterministic and ignores client input; fork preserves license and lineage. E2E: follower sees "Open now"; event fires VFX; creator B forks A's template and lineage shows; visitor rates and house rises in discovery.

### Quality track (runs alongside M1-M11, agreed with David 2026-11-28)
Goal: 95-99% on the judged A01 rubric from the matching camera, with at least 60 fps on the Mac Studio and 30 fps on phones. three.js stays the engine, and the world stays web-first so anyone can join from a link.

- **Q1 - WebGPU renderer (M).** Upgrade `three` (0.170 today) to the current release and run `WebGPURenderer` through R3F 9 (async `gl`), falling back to WebGL2 when WebGPU is missing. Port post-processing to TSL: GTAO, SSR on water, glass and polished floors, TRAA, bloom and AgX. Add automatic quality tiers (Ultra/High/Medium/Low) chosen from GPU detection and a measured frame-time probe, with a user override in settings. Acceptance: the A01 camera renders on both backends; no regressions in the existing E2E; an fps gate per tier; before/after frames from the same camera.
- **Q2 - Blender-baked lighting (L).** Cycles bakes lightmaps (bounced light and soft shadows) for the static city and each house variant at golden hour. They are exported as a second UV set or a KTX2 lightmap and combined in the material with real-time sun and shadows for moving objects. Night Shift can re-bake changed variants (opt-in, time-boxed). Acceptance: A01 judge score rises; lightmap memory stays within budget; the district `.blend` sha is unchanged.
- **Q3 - Asset quality and delivery (M).** KTX2/Basis textures, meshopt geometry and LOD chains via gltf-transform; HDR environment lighting; higher-detail landmark meshes (fountain, facades) from the Blender kits and Poly Haven CC0. Acceptance: per-asset budgets in `asset-budgets.json` hold; load time and fps gates pass.
- **Q4 - Desktop app, gated on quality (M).** A Tauri 2 (Rust) shell loads the same web build, then adds an asset cache, OS-keychain session and auto-update. **It ships only if it measurably beats the browser build** on WebGPU availability, A01 score and fps on this Mac. Otherwise use Electron (bundled Chromium) or stay web-only. Reassess Unreal 5 only if Q1-Q3 cannot reach 95% on A01, and report that with numbers.

## 11. Risks and open decisions for David

Only business decisions are listed; technical risks are handled in sections 8-10.

1. **Membership price, currency and period.** NervixPay links settle in USDC on Polygon while orders are in EUR. Decide the plan price and whether plans are priced in USDC directly (recommended until conversion is defined) and the period (monthly, yearly or both).
2. **Grace and retention lengths.** Proposed: 14-day read-only grace after expiry, then "closed for renovation"; how long a lapsed merchant keeps their plot before it is released.
3. **Merchant verification policy.** Manual admin verification at first, or NervixPay merchant KYC (`nervixpay_get_merchant`, open decision D2) as the default. Who staffs the queue and with what turnaround.
4. **Moderation staffing and SLA** for merchant photos and app reviews while there is no automated image moderation.
5. **Second domain.** The apps and assets origins need a separate registrable domain and TLS (Tailscale Funnel needs a second hostname or another host). Choose and register it.
6. **Email provider for production sign-in.** A paid service is required before any non-demo internet-facing deployment.
7. **Creator economics.** Whether marketplace templates and apps stay free (lineage recorded only) or get revenue share later, and whether Creator status is included in membership or a higher tier.
8. **Refund policy for memberships**, including whether a refunded member's house goes closed immediately (proposed) or at period end.
9. **Desktop signing.** An Apple Developer account ($99/yr) and a Windows code-signing certificate are needed to ship a signed desktop app (Q4).
10. **Paid generation budget.** Whether any paid image-to-3D step is ever allowed for premium merchants, and its per-run budget; the default is none.
