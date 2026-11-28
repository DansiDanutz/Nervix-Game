# For assistants

**The client is open source and untrusted; the server enforces every rule.** Identity, prices, payment state, entitlements, ownership, counters and rewards are decided in `server/`. Anything the browser sends, including what an app iframe, an agent tool or `localStorage` produces, is input to validate, never a decision.

- Read `PROGRESS.md` first; it is the live status. Update it after each meaningful milestone.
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
