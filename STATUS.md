# Status

Verified 2026-11-30 on `main` (`35f267f`). Nothing here is claimed without a command, a commit or a file behind it. Milestone ids (S1, C3, M4, ...) refer to the plan of record, [docs/architecture/world-platform.md section 10.0](docs/architecture/world-platform.md#100-plan-of-record). Old build-plan ids resolve through [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).

Open PRs not on this commit: #36 (district build), #37 (district loader), #38 (retire legacy builders). Re-pin this file after they merge.

## Checks

| Check | Result | Command |
|---|---|---|
| Script tests | 47/47 pass | `node --test scripts/*.test.mjs` |
| World check | `check-world: OK (0 known drift warning(s))` | `node scripts/check-world.mjs` |
| Blender Python tests | 119 tests, OK | `python3 -m unittest discover -s blender/tests` |
| Blender node tests | 25/25 pass | `node --test blender/tests/*.mjs` |
| Server tests | 1047/1047 pass, 0 skipped, 0 cancelled | `cd server && PGHOST=/tmp node --test test/` |
| Type check | clean | `cd app && pnpm exec tsc --noEmit` |
| App unit tests | 1036/1036 pass | `cd app && pnpm test` |
| Browser E2E | **failing.** Full run: 89 passed, 8 skipped, 16 failed of 113 (45.8 min). The machine was heavily loaded (load average 18–23). An earlier run the same day, also under load, was cut off at about test 72 with 14 failures. PR #37's QA on this same commit recorded only 5 failures. | `cd app && E2E_API_PORT=38811 E2E_WEB_PORT=35211 E2E_DB=nervix_planf_e2e PGHOST=/tmp pnpm e2e` |
| Public demo | `/api/health` 200 | `curl` against the URL below |

Not re-run on 2026-11-30: `POST /api/orders` 403 on the public demo, the frame-rate numbers in `docs/PERF.md`, Blender scene validation.

### E2E failures (2026-11-30, full run)

Movement and timing (6): `controls.spec.ts:46` (turn), `touch.spec.ts:69` (turn button), `mouse-steer.spec.ts:96` and `:112`, `street-walk.spec.ts:135` (webgl steadiness), `avatar-look.spec.ts:151` and `hero-body.spec.ts:151` (gait clip never played).

State and flow (9): `avatar.spec.ts:32`, `deed-flow.spec.ts:82`, `npcs.spec.ts:35` (`prop_6bffc702b62e` missing) and `:66`, `passport.spec.ts:152` and `:239`, `player-chat.spec.ts:94` and `presence-place.spec.ts:40` (180 s test timeouts), `product-edit.spec.ts:46` (`edit-status` empty).

PR #37's QA saw only `controls` x2, `npcs:66` and `passport` x2 fail on this commit, so the others may come from load or from leftover state in the E2E database. This is not confirmed. Diagnosing these failures comes before E1.

## Capabilities

| Area | Capability | State | Evidence |
|---|---|---|---|
| Platform | Repo + licence | working | `LICENSE` AGPL-3.0-only |
| Platform | Public demo | **live** | https://dans-mac-studio.tailc56ca0.ts.net:10000, launchd + Tailscale Funnel; payments and paid providers off ([DEPLOY.md](DEPLOY.md)). The deployed commit was not re-checked |
| Platform | Persistence | working | Postgres 16; migrations 001–019 and 021–026 on `main`; 020, 023 and 027–033 reserved ([ledger](server/db/migrations/README.md)) |
| Platform | Safety baseline (M1) | working | `startup-guard.mjs`, `local-only.mjs`, `routes/write-guard.mjs`, 021, 022; PR #16 |
| Platform | World check (A1, A2) | working | district spec and schema, `scripts/check-world.mjs` in CI; PR #33 |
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
| Characters | Presence (S4, C3, C4, C9) | working | identity from the session cookie, origin check, rooms per place, tick snapshots with backpressure, privacy settings (019), 200 per room |
| Characters | Avatars and crowd (C5–C8, K1, AV1, AV2) | working | six presets, hero bodies (`avatar-bodies.json`), skinned K1 rig, crowd interpolation and LOD, fixture walkers, merchant NPCs. Gait clip E2E failed on 2026-11-30 |
| Controls | Keyboard, mouse, touch (CT1, CT4, CT5) | working; E2E failing | movement E2E failed on 2026-11-30 (`controls`, `mouse-steer`); see above ([docs/CONTROLS.md](docs/CONTROLS.md)) |
| Controls | Player chat (CT3) | working | moderated, rate-limited |
| Controls | Camera | working | collision-aware zoom, bound per place (CT6, PR #9) |
| 3D world | Renderer (Q1) | working | WebGPU on hardware adapters, WebGL fallback, `?renderer=` override; the first-draw compile stall (about 5 s) is hidden, not removed |
| 3D world | Blender district | working | district, OpenPoker facade and salon, A01 arrival square, Rodin fountain (PR #32) |
| 3D world | Performance | measured earlier | 60 FPS on GPU, 22–27 FPS in software ([docs/PERF.md](docs/PERF.md)); not re-measured |

## Open

From the [plan of record](docs/architecture/world-platform.md#100-plan-of-record):

1. **E2E suite red.** Diagnose the 16 failures (load, test-database state, or real); fix or quarantine each. This comes before E1.
2. **Foundation:** merge #38, #36, #37; then E1 (retire `CityScene`, PR #43 open), C (binary reconcile, blocked), and re-pin this file (F).
3. **Visual quality (V2–V5).** Baseline 34.4% and round 1 49.0% are stated only in the commit messages of `1502c4e` and `7c647b7`, with no judge record committed; round 2 unjudged. `docs/art-direction/a01-rubric.md` still holds a provisional 42.7 pre-score, and there is no judged scorecard file. Target 95–99%.
4. **B5, a second street** (migration 020), after #37.
5. **Platform:** M2 decision (preset path or avatar spec), M3 leftovers, Q3, then M5–M12. None of M5–M12 has started.
6. **Mobile:** 30 fps on phones is a target, not a gate (D14).
7. **Live services need keys:** NervixPay credentials, `RESEND_API_KEY`, an agent model provider. All are absent by design in the public demo.
