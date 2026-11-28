# Status

Verified 2026-11-28 on `main` (`93d48f5`). Nothing here is claimed without a command, a commit or a file behind it. Build-plan milestone ids (S1, C3, ...) refer to [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).

## Checks

| Check | Result | Command |
|---|---|---|
| Server tests | 627 tests, 0 failures (one run reported 1 cancelled; not reproduced) | `cd server && node --test test/` |
| App unit tests | 638/638 | `cd app && pnpm test` |
| Type check | clean | `cd app && pnpm exec tsc --noEmit` |
| Browser E2E | 66 passed, 3 skipped (last recorded run) | `cd app && pnpm e2e`; log `docs/evidence/slice/e2e-zoom-green.log` |
| Public demo | page and `/api/health` 200, `POST /api/orders` 403 | `curl` against the URL below |

## Capabilities

| Area | Capability | State | Evidence |
|---|---|---|---|
| Platform | Repo + licence | working | `LICENSE` AGPL-3.0-only |
| Platform | Public demo | **live** | https://dans-mac-studio.tailc56ca0.ts.net:10000, deployed from `12aaa77` via launchd + Tailscale Funnel; payments and paid providers off ([DEPLOY.md](DEPLOY.md)) |
| Platform | Persistence | working | Postgres 16, migrations 001–019; orders, properties, campaigns, conversations, quest progress survive restart |
| Identity | Email sign-in | working | single-use hashed 6-digit codes (`auth.mjs`, 007, 013 sessions); sent via Resend from nervix.space when `RESEND_API_KEY` is set, otherwise a labelled `devCode` |
| Businesses | Merchant authority (S1) | working | edits bound to the verified house owner (`house-authority.mjs`, 015); visitor and cross-owner edits rejected |
| Businesses | Plot registry and world directory (B1–B3) | working | transactional plot allocation (017); plots and obstacle heights exported from Blender |
| Businesses | Signboards and interiors (B4, K2) | working | nine modular house variants with interiors |
| Businesses | Walk-in houses | working | DanGG Studio and Test Builder, each bound to its owner's records |
| Products | Server pricing (S2) | working | order totals recomputed from the catalogue; client prices ignored |
| Products | Listings and display (P1, K3, P3–P5) | working | listing display schema (018), seven product categories, slot assignment, owner editing, one catalogue per house |
| Payments | Order/payment state machine | working | `ledger.mjs`; pending, failed, cancelled, expired, refunds; duplicate events never double-fulfil |
| Payments | Live NervixPay | working when configured | `nervixpay.live.mjs`; payment links registered before return; signed `payment.paid` verified end to end (`09ef5b9`); needs `NERVIXPAY_AGENT_TOKEN` / `NERVIXPAY_WEBHOOK_SECRET` |
| Payments | Demo adapter | working | `nervixpay.demo.mjs`, labelled simulated |
| Merchant AI | AI employees (S3, CT2) | working (offline provider) | grounded on approved knowledge and the real catalogue; confirmation before checkout; private per-user conversations (016); monthly cap; `AGENT_MODEL_*` swaps in a remote model |
| Merchant AI | Voice | captions only | speech synthesis removed from the merchant panel |
| Ads | Paid campaigns | working (demo) | `campaigns.mjs`, `AdsPanel.tsx`; unpaid campaigns never serve |
| Admin | Moderation | working | role-gated `/admin/*`, suspend/reinstate, audit trail (010) |
| Apps | App catalogue | working (demo connectors) | per-merchant connect, tenant isolated |
| Quest | Lost Seals | working | sequential steps, 3 seals, no purchase needed, persisted |
| Characters | Presence (S4, C3, C4, C9) | working | identity from the session cookie, origin check, rooms per place, tick snapshots with backpressure, privacy settings (019) |
| Characters | Avatars and crowd (C5–C8, K1) | working | six presets, skinned K1 rig with idle/walk/run/talk, crowd interpolation and LOD, fixture walkers, merchant NPCs |
| Controls | Keyboard, mouse, touch (CT1, CT4, CT5) | working | WASD/arrows, run, turn, drag-look, escape layers, touch pad, control settings, pointer lock ([docs/CONTROLS.md](docs/CONTROLS.md)) |
| Controls | Player chat (CT3) | working | moderated, rate-limited |
| Controls | Camera | working | collision-aware zoom by wheel, pinch and reset, bound per place; smooth acceleration walking (#5, #8, #9) |
| 3D world | Blender district | working | Blender 5.3.0; district, OpenPoker facade and salon, A01 arrival square; validation 12/12 |
| 3D world | Performance | measured | 60 FPS on GPU (Metal, vsync-capped), 22–27 FPS in software rendering ([docs/PERF.md](docs/PERF.md)); three.js lazy-loaded on **Enter the city** |

## Open

1. **Visual quality (V2–V5).** V1 (A01 camera harness and weighted rubric) is done. Fidelity round 1 lifted the judged A01 score from 34.4% to 49.0%. Round 2 (PBR textures, bake, fountain, people, dressing) is built but unjudged because its capture was blocked by the disk guard. Lighting, materials/KTX2, density and the final sign-off remain.
2. **B5, a second street or district** (migration 020, chunk streaming per district), not started.
3. **Mobile frame-rate floor** not set; touch works but is outside the DONE gate (decision D14 in the build plan).
4. **Live services need keys:** NervixPay credentials, `RESEND_API_KEY`, an agent model provider. All are absent by design in the public demo.
