# For assistants

**The client is open source and untrusted; the server enforces every rule.** Identity, prices, payment state, entitlements, ownership, counters and rewards are decided in `server/`. Anything the browser sends, including what an app iframe, an agent tool or `localStorage` produces, is input to validate, never a decision.

- **Process first:** [`docs/operating-model.md`](docs/operating-model.md) defines lanes and rights, the session start protocol, work orders, the definition of done, PR/QA and handoff. Every PR declares its `Lane:`; CI enforces it.
- Read `STATUS.md` for the live status and `PROGRESS.md` for the milestone log. Update them after each meaningful milestone.
- The specification is `docs/MASTER_PROMPT.md`. Asset rules are `docs/ASSETS.md`.
- The platform plan of record and threat model is [`docs/architecture/world-platform.md`](docs/architecture/world-platform.md). Deployment, the public demo and the boot guards are in [`DEPLOY.md`](DEPLOY.md). Migration numbers are assigned only in [`server/db/migrations/README.md`](server/db/migrations/README.md).
- Blender is the visual source of truth. Never claim a `.blend` or export exists without running Blender and verifying the file.
- Automation touches only the `NERVIX_MANAGED` collection. Hand-edited assets are never deleted or rewritten.
- No secrets, credentials or customer records in `.blend` files, exports or git.
- Payments: server-side only. A redirect or an agent statement is never proof of payment.
- Merchant data (names, logos, catalogs, ad creatives) loads at runtime; never bake it into the city.
- Commit small, verified steps. `main` is merge-only once the repo is shared.

## Adding a route

1. Identity comes only from `resolveUser`; never from a body field such as `userId`. Prices come from the server catalogue, never from the request.
2. Use an existing guard (`requireMerchantOwner`, `authorizeHouseEdit`, `requireAdmin`) or add one in `house-authority.mjs` with a test that maps the route to it.
3. Writes are JSON and pass the dispatcher's write guard (`writeRefusal`). Only an HMAC-verified raw-body route (the payment webhook) may skip it, and that exception must be explicit and tested.
4. Classify every write route in `server/src/routes/public-demo-policy.mjs`. **Anything touching money (orders, payments, memberships, campaigns, payouts), creator content (uploads, apps, market assets) or admin actions defaults to `PUBLIC_DEMO_DISABLED`.** Move it to `PUBLIC_DEMO_LIMITED` or `PUBLIC_DEMO_ALLOWED` only after a review that says why it is safe on the open internet, and note that review in the commit. (The admin routes allowed today are safe there only because the public demo demotes every admin to player.) An unclassified write route makes the server refuse to start in public demo mode.
5. Add a row to the threat table in the plan when the route opens a new risk, and a test that proves the mitigation (a non-owner gets 403, a forged field is ignored).

## The first untouched frame rule

Applies to every agent (Codex, ERNIE, Opus and any other) and to every change that can alter what the player sees: Blender scenes and exports, renderer, tone mapping, post, lighting, materials, camera, avatar and HUD.

1. Build from the player's eye level, not from a free or overhead camera.
2. Export, then enter through the normal game page: `/`, sign up through the gate, enter. No `?cam` override, no dev hooks that move the camera or hide anything.
3. Take the first settled frame with no input after entering.
4. That frame must show the fountain unobstructed (the avatar never covers it), with the fountain and the A01 anchors (cafe awning on the left, the square behind the fountain) in frame.
5. The A01 similarity score of that frame must not fall below the recorded baseline minus its tolerance.

Spawn coordinates being right is not enough; the frame is what counts.

Enforced by:
- [`app/e2e/first-frame-quality.spec.ts`](app/e2e/first-frame-quality.spec.ts): scores the first settled canvas at 1672x941 against `assets/references/A01-plaza.png` with [`app/src/quality/a01Score.ts`](app/src/quality/a01Score.ts) (0.5 x luma SSIM + 0.5 x (1 - RGB histogram distance)), records the backend, tier and median fps over 3 s in `docs/evidence/q1/first-frame-score-<backend>.json`, and fails when the score drops below that backend's floor in [`app/e2e/baselines/first-frame.json`](app/e2e/baselines/first-frame.json) (`backends.<backend>.score - tolerance`, on the tier it was recorded on). It runs once per backend, each forced through `?renderer=` (WebGPU is the default path, WebGL the fallback), so both are gated in every GPU run; `NERVIX_FIRST_FRAME_RENDERER=webgl|webgpu` runs one only. The floors were recorded with `PW_GL=metal`: other GL modes record evidence but skip the gate, and WebGPU skips without an adapter.
- [`app/e2e/arrival.spec.ts`](app/e2e/arrival.spec.ts): eye-level spawn facing the square, unobstructed sightline to the fountain, the avatar covering neither the fountain nor the cafe awning, and a clean HUD.

Raise the baseline only after an accepted improvement: run the spec three times with `NERVIX_RECORD_FIRST_FRAME=1` on the GPU (`PW_GL=metal`), check the spread is below the tolerance, and commit the new baseline with the frame. Never lower it to make a change pass.
