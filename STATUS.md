# Status

Verified 2026-12-01 on `main` (`4d7332a`, the merge of PR #41). Merged since, not re-verified here: #42, #45, #46 and #43 (E1), giving `main` at `e3e75ed`. Nothing here is claimed without a command, a commit or a file behind it. Milestone ids (S1, C3, M4, ...) refer to the plan of record, [docs/architecture/world-platform.md section 10.0](docs/architecture/world-platform.md#100-plan-of-record). Old build-plan ids resolve through [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).

Merged since the last pin (`35f267f`): #38 (E2, legacy builders retired), #36 (B, `build-district.mjs`), #37 (D, district loader and `?district=`), #39 (F, plan of record), #40 (deterministic E2E baseline), #41 (warmer interiors, signs, local character). `main` has since moved on (#42 casino entry, #45 casino seat flow, #46 seed fix, #43 E1); the checks below were not run on those commits.

## Checks

| Check | Result | Command |
|---|---|---|
| Script tests | 65/65 pass | `node --test scripts/*.test.mjs` |
| World check | `check-world: OK (0 known drift warning(s))` | `node scripts/check-world.mjs` |
| Blender Python tests | 153 tests, OK | `python3 -m unittest discover -s blender/tests` |
| Blender node tests | 25/25 pass | `node --test blender/tests/*.mjs` |
| Server tests | 1060/1060 pass, 0 skipped, 0 cancelled | `cd server && PGHOST=/tmp node --test test/` |
| Type check | clean | `cd app && pnpm exec tsc --noEmit` |
| App unit tests | 1101/1101 pass | `cd app && pnpm test` |
| Browser E2E (Studio) | **failing.** 102 passed, 3 failed, 8 skipped of 113 (45.9 min). SwiftShader, 1 worker, fresh database. Load average 16.56–30.48 (19.83 at start, 21.62 at end) | `cd app && E2E_API_PORT=38931 E2E_WEB_PORT=35331 E2E_DB=nervix_e0b_e2e PGHOST=/tmp pnpm e2e` |
| Browser E2E (Mac mini via `duo`) | **failing.** 98 passed, 7 failed, 8 skipped of 113 (47.1 min). SwiftShader, 1 worker, fresh database on a temporary Postgres 16 cluster. Load average 3.67–10.76 (1.3 idle before the run) | the same, with `E2E_API_PORT=38932 E2E_WEB_PORT=35332 E2E_DB=nervix_e0b_mini_e2e PGPORT=55433` |
| Public demo | `/api/health` 200 (`"demo":true`); `POST /api/orders` 403 `demo_disabled` | `curl` against the URL below |

Not run on 2026-12-01: the frame-rate numbers in `docs/PERF.md`; Blender scene validation or a render inside Blender (only the Blender unit tests ran); the `PW_GL=metal` first-frame gate (both E2E runs used SwiftShader, so the Metal-only floors were skipped); the WebGPU E2E variants (no adapter under SwiftShader); the 8 specs that skip themselves; public demo write paths other than `POST /api/orders`.

### E2E failures (2026-12-01)

| Spec | Studio | Mac mini | Rerun alone | Likely cause (not confirmed) |
|---|---|---|---|---|
| `presence-place.spec.ts:47` (assert `:72`) | failed | failed | fails on both hosts (Studio load ~20–23, mini ~7.8): `shows(a,b)` never becomes false within 5000 ms | deterministic; PR #47 (open) attributes it to the test racing A's first house frame |
| `street-walk.spec.ts:192` webgl (assert `:210`) | failed | failed | fails on both hosts: pool frames captured 1, expected >10 | deterministic under SwiftShader; PR #44 (open) attributes it to a fixed 1 s capture window at 1–2 fps |
| `product-edit.spec.ts:74` | failed | failed | passes on Studio (39.5 s), fails on mini | `player never spawned; boot state {backend:null, scene:false}` (e2e helpers line 34): slow SwiftShader boot, or a boot-time regression |
| `product-edit.spec.ts:46` | passed | failed | fails on mini | same `player never spawned` as `:74` |
| `talk-merchant.spec.ts:58` | passed | failed | passes on mini | flake: `player never spawned` during the full run |
| `avatar.spec.ts:32` | passed | failed | passes on mini | flake: 90 s timeout waiting for `side-menu` (`:25`) |
| `controls.spec.ts:33` | passed | failed | passes on mini | flake: distance ratio 1.216 < 1.6 (`:42`), measured over `waitForTimeout(600)` |

The 16 failures recorded on `35f267f` are down to 3 on the Studio. Neither host was idle, so E0 is not met.

## Capabilities

| Area | Capability | State | Evidence |
|---|---|---|---|
| Platform | Repo + licence | working | `LICENSE` AGPL-3.0-only |
| Platform | Public demo | **live** | https://dans-mac-studio.tailc56ca0.ts.net:10000, launchd + Tailscale Funnel; payments and paid providers off ([DEPLOY.md](DEPLOY.md)). The deployed commit was not re-checked |
| Platform | Persistence | working | Postgres 16; migrations 001–019 and 021–026 on `main`; 020, 023 and 027–033 reserved ([ledger](server/db/migrations/README.md)) |
| Platform | Safety baseline (M1) | working | `startup-guard.mjs`, `local-only.mjs`, `routes/write-guard.mjs`, 021, 022; PR #16 |
| Platform | World check (A1, A2) | working | district spec and schema, `scripts/check-world.mjs` in CI; PR #33 |
| Platform | District build (B) | working | `node scripts/build-district.mjs` with a deterministic input stamp and a lightmap reuse layout check ([docs/district-build.md](docs/district-build.md)); PR #36 |
| Platform | District loader (D) | working | district registry, district-scoped presence ids, `?district=`; PR #37 |
| Identity | Email sign-in | working | single-use hashed 6-digit codes (`auth.mjs`, 007, 013 sessions), burned after 5 misses (022); sent via Resend when `RESEND_API_KEY` is set, otherwise a labelled `devCode` for this machine only |
| Memberships | Plans, trial, checkout (M3) | working (demo adapter); live off | 024, `membership.mjs`, `routes/memberships.mjs`, signed webhook; PR #19 |
| Businesses | Merchant authority (S1) | working | edits bound to the verified house owner (`house-authority.mjs`, 015) |
| Businesses | Deed flow and Business Passport (M4) | working | 025, 026, deed wizard, admin passport queue, publish/unpublish, `/h/:slug`; PRs #23, #25 |
| Businesses | Plot registry and world directory (B1–B3) | working | transactional plot allocation, one house per merchant (017); public, rate-limited `GET /world/houses` |
| Businesses | Signboards and interiors (B4, K2) | working | nine modular house variants with interiors |
| Products | Server pricing (S2) | working | order totals recomputed from the catalogue; client prices ignored |
| Products | Listings and display (P1, K3, P3–P5) | working | listing display schema (018), seven product categories, slot assignment, owner editing, one catalogue per house |
| Payments | Order/payment state machine | working | `ledger.mjs`; pending, failed, cancelled, expired, refunds; duplicate events never double-fulfil |
| Payments | Live NervixPay | working when configured | `nervixpay.live.mjs`; needs `NERVIXPAY_AGENT_TOKEN` / `NERVIXPAY_WEBHOOK_SECRET` |
| Payments | Demo adapter | working | `nervixpay.demo.mjs`, labelled simulated |
| Merchant AI | AI employees (S3, CT2) | working (offline provider) | grounded on approved knowledge and the real catalogue; private per-user conversations (016); `AGENT_MODEL_*` swaps in a remote model |
| Merchant AI | Voice | captions only | D8 |
| Ads | Campaigns | create, pause, cancel work; **pay refused** | `POST /campaigns/:id/pay` returns 403 until M3 wires it to the dispatcher, so no campaign can be paid or served |
| Admin | Moderation | working | role-gated `/admin/*`, suspend/reinstate, audit trail (010) |
| Apps | App catalogue | working (demo connectors) | per-merchant connect, tenant isolated; hardcoded in `apps.mjs` until M9 |
| Quest | Lost Seals | working | sequential steps, 3 seals, no purchase needed, persisted |
| Characters | Presence (S4, C3, C4, C9) | working | identity from the session cookie, origin check, rooms per place (district-scoped since PR #37), tick snapshots with backpressure, privacy settings (019), 200 per room |
| Characters | Avatars and crowd (C5–C8, K1, AV1, AV2) | working | six presets, hero bodies (`avatar-bodies.json`), skinned K1 rig, crowd interpolation and LOD, fixture walkers, merchant NPCs. The gait clip specs were not among the 2026-12-01 failures; `avatar.spec.ts:32` failed once on the mini and passed alone |
| Controls | Keyboard, mouse, touch (CT1, CT4, CT5) | working | no movement spec failed on the Studio on 2026-12-01; `controls.spec.ts:33` failed once on the mini and passed alone; see above ([docs/CONTROLS.md](docs/CONTROLS.md)) |
| Controls | Player chat (CT3) | working | moderated, rate-limited |
| Controls | Camera | working | collision-aware zoom, bound per place (CT6, PR #9) |
| 3D world | Renderer (Q1) | working | WebGPU on hardware adapters, WebGL fallback, `?renderer=` override; the first-draw compile stall (about 5 s) is hidden, not removed |
| 3D world | Blender district | working | district, OpenPoker facade and salon, A01 arrival square, Rodin fountain (PR #32) |
| 3D world | Performance | measured earlier | 60 FPS on GPU, 22–27 FPS in software ([docs/PERF.md](docs/PERF.md)); not re-measured |

## Open

From the [plan of record](docs/architecture/world-platform.md#100-plan-of-record):

1. **E0, E2E suite red.** 3 failures on the Studio, 7 on the mini (table above). PR #44 (`street-walk:192`) and PR #47 (`presence-place:47`) are open. Still needed: the `product-edit` boot failures, then a full run on an idle machine with a fresh E2E database.
2. **E1, retire `CityScene`:** merged (PR #43, `e3e75ed`). Its E2E failures matched `main` exactly in the mini comparison run and are tracked under E0. Follow-ups: dead `replacesChunks` (contracts), stale "API offline" text in `App.tsx` and `SETUP.md`, and unused `app/public/manifest.json` and root GLBs (world-art).
3. **C, binary reconcile:** unblocked by B and D; needs one owner and a clean `main` checkout.
4. **B5, a second street** (migration 020): unblocked now that B and D have merged.
5. **Visual quality (V2–V5).** Baseline 34.4% and round 1 49.0% are stated only in the commit messages of `1502c4e` and `7c647b7`, with no judge record committed; round 2 unjudged. `docs/art-direction/a01-rubric.md` still holds a provisional 42.7 pre-score, and there is no judged scorecard file. Target 95–99%.
6. **Platform:** M2 decision (preset path or avatar spec), M3 leftovers, Q3, then M5–M12. None of M5–M12 has started.
7. **Mobile:** 30 fps on phones is a target, not a gate (D14).
8. **Live services need keys:** NervixPay credentials, `RESEND_API_KEY`, an agent model provider. All are absent by design in the public demo.

## Presence startup and favicon repair — 2026-12-02

Work order: repair the public site's presence startup warning and missing favicon.
Lane: client, world-art. Presence already accepted a plaza join and returned live players in Chrome; the warning came from retiring a CONNECTING socket during session startup. Retirement now waits for open before closing, with application handlers detached. Added SVG favicon declaration and conventional ICO fallback.

Regression evidence: `node --test app/src/net/presenceRetirement.test.ts` failed before the fix (1 pass, 1 fail), then targeted presence tests passed 17/17. `npm test` passed 1230/1230, no skips; `npm run build` passed including TypeScript. Existing dependencies reused, no installation. Live Chrome acceptance: production deployment `dpl_GXmJ2sUfdxZTEa8h4aTwcU9pKUx1`, both icons HTTP 200 with image content types, no console errors/warnings after cache-bypassing reload, two presence sockets welcomed into plaza and remote movement received. Landing images all loaded. No server, authentication, payment or Blender changes.
