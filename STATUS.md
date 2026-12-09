# Status

Verified 2026-12-02 on `main` (`3092ba9`, the merge of PR #78), except the browser E2E, which ran on `41d978e` (the merge of PR #70, eight merges earlier). Nothing here is claimed without a command, a commit or a file behind it. Milestone ids (S1, C3, M4, W1, ...) refer to the plan of record, [docs/architecture/world-platform.md section 10.0](docs/architecture/world-platform.md#100-plan-of-record). Old build-plan ids resolve through [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).

Merged since the last pin (`4d7332a`): #42 to #56 by other sessions (casino entry and seat flow, E1, the six visual steps, the landing portal), and #58 to #78 on 2026-12-02 (the shader precompile, world content W1 to W6, the journal, CI and server fixes; see [PROGRESS.md](PROGRESS.md)). Merged after this pin and not covered by the checks below: #79 (the conversation race fix); its branch, merged with `main`, passed the server suite (1208) and the app unit tests (1569) before it merged. Then #80 to #98 on the afternoon of 2026-12-02 (the town map, plaques, the town guide, the notice board, the Tally, emotes, the fountain wish, walking tours, finding the guide, the phone menu, request-body, connection and int4 bounds; see [PROGRESS.md](PROGRESS.md)). Each passed CI and its own checks before it merged; the table below was not re-run for them. Then #105 to #116 by other sessions on 2026-12-05 (world audit hardening, click-to-move, the casino salon), and #117 to #123 on 2026-12-06 (the Handbook chapters, townsfolk lines and landmark trivia, Explorer firsts, phone layout, and the click-walk and salon-route repairs; see [PROGRESS.md](PROGRESS.md)), each verified on its own branch and by CI; the table below was not re-run for them. Then #125 to #130 on 2026-12-06: the Market Corner (W7), with the work order, the `market-room` contract, `GET /market` with an independent security review, the corner, its notes panel and public page, the guide tip and Handbook chapter, and these docs. Each was verified on its own branch and by CI; the table below was not re-run for them. Then #132 and #133 on 2026-12-06: the Market Corner feed checks the SemeOS tips every 30 minutes and the market data every 4 hours, and its timer follows each part's due time (see [PROGRESS.md](PROGRESS.md)). Both passed CI, the full server suite (1423 tests, none skipped) and the repository's script tests on their branches, and both were installed on the public demo on 2026-12-06; the table below was not re-run for them.

## Checks

| Check | Result | Command |
|---|---|---|
| Script tests | 65/65 pass | `node --test scripts/*.test.mjs` |
| World check | `check-world: OK (0 known drift warning(s))` | `node scripts/check-world.mjs` |
| Blender Python tests | 195 tests, OK | `python3 -m unittest discover -s blender/tests` |
| Blender node tests | 25/25 pass | `node --test blender/tests/*.mjs` |
| Contract tests | 16/16 pass | `node --test shared/contracts/districts/*.test.mjs` |
| Server tests | 1189/1189 pass, 0 skipped | `cd server && PGHOST=/tmp node --test test/` |
| Type check | clean | `cd app && pnpm exec tsc --noEmit` |
| App unit tests | 1569/1569 pass | `cd app && pnpm test` |
| Browser E2E (Studio, GPU) | **failing.** 116 passed, 10 failed, 3 skipped of 129 (25.3 min) on `41d978e`. `PW_GL=metal`, 1 worker, fresh database. The machine was busy: other test runs shared the GPU | `cd app && PW_GL=metal E2E_API_PORT=39031 E2E_WEB_PORT=35431 E2E_DB=nervix_full_e2e PGHOST=/tmp pnpm e2e` |
| CI | green on `3092ba9`, and since #68 the server job fails when a server test fails | GitHub Actions |
| Public demo | not re-checked on 2026-12-02 | |

Not run on 2026-12-02: the browser E2E on `3092ba9` or under SwiftShader; the Mac mini; the frame-rate numbers in `docs/PERF.md` other than the first-draw stall; Blender scene validation or a render inside Blender; any phone.

### E2E failures (2026-12-02, `41d978e`)

| Spec | Error | State |
|---|---|---|
| `world-houses.spec.ts:103` | the Handbook named two fixture merchants in `app/src` | **fixed after the run** (#76) |
| `seal-beacons.spec.ts:26` | the first seal's beacon never appeared: "consult the guide" was lost when the guide was opened and closed while the previous step was saving | **fixed after the run** (#76); passes alone |
| `starting-journey.spec.ts:209` | 8 min, then a timeout clicking "Appearance": a visible in-world door label is drawn above the side menu and takes the click | open; a fix for world labels' stacking and pointer events is in progress |
| `avatar-look.spec.ts:151` | `the player group holds skinned_avatar_<preset>` | open; expects the K1 body, and the default became an AV2 hero in `805bc7a` |
| `avatar-look.spec.ts:194` | `pedestrian_fountain_arc height 2.2998` against 1.8 m | open; either a stale measurement or pedestrians drawn too tall, not yet established |
| `avatar.spec.ts:32` | a deep-equality failure on the preset and body | open; same family as the two above |
| `casino-stairs-collision.spec.ts:117` | `could not reach (-6.5, -2); stuck at (-5.85, 0.21, -5.25)` | open; not investigated |
| `first-frame-quality.spec.ts:131` on webgl | `webgl clarity gate` | open; fails on `84797e8` too, so it predates 2026-12-02. The webgpu gate passes but is marginal: four runs of unmodified `main` measured its `groundFar` Tenengrad at 14159 to 14597 against a floor of 14155 |
| `street-walk.spec.ts:192` on webgpu | `no quality tier change while walking` | flake under load: 1 of 2 runs on unmodified `main` |
| `street-walk.spec.ts:192` on webgl | `no camera jump between frames (m/s)` | not seen before; the machine was busy; not investigated |

E0 is not met: the suite is red, and it has not been run on an idle machine.

## Capabilities

| Area | Capability | State | Evidence |
|---|---|---|---|
| Platform | Repo + licence | working | `LICENSE` AGPL-3.0-only |
| Platform | Public demo | **live** | https://world.nervixpay.live, launchd + Tailscale Funnel; payments and paid providers off ([DEPLOY.md](DEPLOY.md)). The deployed commit was not re-checked |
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
| Merchant AI | AI employees (S3, CT2) | working (offline provider) | grounded on approved knowledge and the real catalogue; private per-user conversations (016), now appended atomically so two quick messages cannot lose one (#79); the offline assistant states real prices and answers "what do you sell", "how much is X", "do you have X" and "the cheapest" from the catalogue only (#77); `AGENT_MODEL_*` swaps in a remote model |
| Merchant AI | Voice | captions only | D8 |
| Ads | Campaigns | create, pause, cancel work; **pay refused** | `POST /campaigns/:id/pay` returns 403 until M3 wires it to the dispatcher, so no campaign can be paid or served |
| Admin | Moderation | working | role-gated `/admin/*`, suspend/reinstate, audit trail (010) |
| Apps | App catalogue | working (demo connectors) | per-merchant connect, tenant isolated; hardcoded in `apps.mjs` until M9 |
| Quest | Lost Seals | working | five sequential steps and 3 seals, no purchase needed, persisted on a fresh database too (#60); playable end to end through the UI (W1, #61): `e2e/lost-seals.spec.ts` walks a new visitor from the fountain to the third seal. A golden seal hovers where the next one waits (#64); townsfolk point the way (#65); the guide tells a second story for every place afterwards (#70) |
| 3D world | Landmarks and the District guide (W1) | working | seven landmarks with stories, placed from the slice layout and from objects measured in the arrival GLB (`world/landmarks.ts`, `scene/useLandmarkFootprints.ts`); the guide lists them with a bearing from the player; PR #61 |
| World content | Townsfolk voices (W2) | working, GPU tier only | 64 caption lines across four roles, spoken when the player walks up, one bubble at a time; nothing in the first frame; #63, #65 |
| World content | Town guide | working, GPU tier only (#89) | a standing figure seven metres east of the spawn, behind the arrival camera (`scene/townGuideSpot.test.ts`); walking up shows a greeting and a tip card, E or the button brings the next of 14 tips, the first about the player's own quest step; tips pinned to the code (`world/townGuideTips.test.ts`); `e2e/town-guide.spec.ts` |
| World content | Traveller's Handbook (W3) | working | a searchable side panel of about 1,900 words, facts pinned to the code in tests; names no fixture merchant (#67, #76) |
| World content | Traveller's journal (W4) | working | contract `shared/contracts/landmarks.json` (#69); migration 034 and `GET`/`POST /me/journal`, session-bound, rate-limited, security-reviewed (#71); the Journal panel and "added" notice (#75). A keepsake: no reward, and the server does not check the player stood there |
| World content | Postcards (W5) | working | photo mode on P or the menu; saves a captioned PNG on both backends; no network request; #73 |
| World content | Compass strip (W6) | working | marks landmarks and the quest's destination as the player turns; appears once the player explores; #72 |
| World content | Plaques and town map | working | a plaque on each landmark read on F (#86); a town map on M (#88) |
| World content | Notice board, Tally, emotes, wish, tours | working | a notice for each day (#91); a Tally of finished lines in the Journal (#92); emotes on 1 to 4 (#93); a wish at the fountain, one reply a day (#96); walking tours between landmarks (#97) |
| Characters | Presence (S4, C3, C4, C9) | working | identity from the session cookie, origin check, rooms per place (district-scoped since PR #37), tick snapshots with backpressure, privacy settings (019), 200 per room |
| Characters | Avatars and crowd (C5–C8, K1, AV1, AV2) | working | six presets, hero bodies (`avatar-bodies.json`), skinned K1 rig, crowd interpolation and LOD, fixture walkers, merchant NPCs. The gait clip specs were not among the 2026-12-01 failures; `avatar.spec.ts:32` failed once on the mini and passed alone |
| Controls | Keyboard, mouse, touch (CT1, CT4, CT5) | working | no movement spec failed on the Studio on 2026-12-01; `controls.spec.ts:33` failed once on the mini and passed alone; see above ([docs/CONTROLS.md](docs/CONTROLS.md)) |
| Controls | Player chat (CT3) | working | moderated, rate-limited |
| Controls | Camera | working | collision-aware zoom, bound per place (CT6, PR #9) |
| 3D world | Renderer (Q1) | working | WebGPU on hardware adapters, WebGL fallback, `?renderer=` override; the square's pipelines are compiled before its first draw with the page left responsive (#58, `scene/arrivalCompile.ts`, `e2e/first-draw-stall.spec.ts`, numbers in [docs/PERF.md](docs/PERF.md)). Not precompiled: the shadow pass, so the first drawn frame still takes 650-850 ms at a 4x slower CPU |
| 3D world | Blender district | working | district, OpenPoker facade and salon, A01 arrival square, Rodin fountain (PR #32) |
| 3D world | Performance | measured earlier | 60 FPS on GPU, 22–27 FPS in software ([docs/PERF.md](docs/PERF.md)); not re-measured |

## Open

From the [plan of record](docs/architecture/world-platform.md#100-plan-of-record):

1. **E0, E2E suite red.** 10 failures on `41d978e` (table above); two are fixed since (#76). The stale avatar and casino-stairs specs were repaired (#87). Still open: `starting-journey`'s `expectWearing` (the M2 decision), the WebGL clarity gate (`groundFar`, red on `main`), and the two `street-walk` flakes. Then a full run on an idle machine with a fresh E2E database.
2. **Server hardening:** request bodies are bounded (#83), amounts outside int4 are refused (#84) and connections are capped (#90). Still open: the demo proxy has no upstream timeout, and `/builders` answers an error with status 200.
3. **Phones:** at 390 and 320 px the collapsed Menu button sat under the chat input; the fix is PR #98. After it: the journal's "added" notice draws over the chat field, the compass distance caption is dropped at 375 px and below, and panels are tight on short screens.
4. **Q1-rest:** stage the shadow pass over the first frames, then tighten `first-draw-stall.spec.ts`; a per-tier fps gate.
5. **C, binary reconcile:** unblocked by B and D; needs one owner and a clean `main` checkout.
6. **B5, a second street** (migration 020): unblocked.
7. **Visual quality (V2-V5).** No judged scorecard file is committed; `docs/art-direction/a01-rubric.md` still holds a provisional 42.7 pre-score. Target 95-99%.
8. **Platform:** M2 decision (preset path or avatar spec), M3 leftovers, Q3, then M5-M12. None of M5-M12 has started.
9. **World content follow-ups:** a modelled seal instead of a plain medallion; landmark anchors in the district spec once C lands; the Handbook does not yet cover emotes, the Tally, the wish or walking tours. (The bubble size cap landed in #82.)
10. **Mobile:** 30 fps on phones is a target, not a gate (D14).
11. **Live services need keys:** NervixPay credentials, `RESEND_API_KEY`, an agent model provider. All are absent by design in the public demo.

## Presence startup and favicon repair — 2026-12-02

Work order: repair the public site's presence startup warning and missing favicon.
Lane: client, world-art. Presence already accepted a plaza join and returned live players in Chrome; the warning came from retiring a CONNECTING socket during session startup. Retirement now waits for open before closing, with application handlers detached. Added SVG favicon declaration and conventional ICO fallback.

Regression evidence: `node --test app/src/net/presenceRetirement.test.ts` failed before the fix (1 pass, 1 fail), then targeted presence tests passed 17/17. `npm test` passed 1230/1230, no skips; `npm run build` passed including TypeScript. Existing dependencies reused, no installation. Browser target acceptance recorded in the repair chat after deployment. No server, authentication, payment or Blender changes.
