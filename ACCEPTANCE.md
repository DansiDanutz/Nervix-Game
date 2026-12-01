# Acceptance walkthrough

Each criterion from `MASTER_PROMPT.md` §17, with the evidence that exists today and an
honest status. Re-verified 2026-11-28 on `main` (`daa3700`). "Met (demo)" means the flow works end to end
against the demo adapters, with a live path available once credentials are set.

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Sign in, create avatar, explore, return with saved progress | Met | `AuthPanel` email→code→verified session (Resend when configured); avatar presets chosen in the picker persist across reload (`e2e/avatar.spec.ts`); quest progress persists in Postgres |
| 2 | Merchant gets exactly one property and agent; retry creates no duplicate | Met | `provision.mjs` tests; API retry returns `created:false`; transactional plot allocation (B1, migration 017) |
| 3 | Two sessions see each other without sharing merchant conversations | Met | presence rooms per place with identity from the session cookie (`e2e/presence-place.spec.ts`); conversations keyed per (property, user) (S3, migration 016) |
| 4 | Intro adventure completable without a purchase | Met | `quests.mjs` tests; 3 seals, no payment path |
| 5 | Agent answers from its own merchant information, flags gaps, respects permissions | Met (offline provider) | approved knowledge and the house's own listings only (`e2e/house-catalogue.spec.ts`, `talk-merchant.spec.ts`); tool authorization; `cap_reached` |
| 6 | Enabled app opens in correct context; unauthorized connection rejected | Met (demo connectors) | app catalogue connect/disconnect with tenant isolation; each house carries its owner's app URL |
| 7 | Purchase reaches verified payment, receipt/entitlement; duplicates cause no double fulfilment | Met | ledger tests; server-side pricing (S2); live NervixPay link plus signed `payment.paid` verified end to end (`09ef5b9`); duplicate events return the same order |
| 8 | Pending/failed/cancelled/expired/late payments accurate | Met (demo) | ledger transition tests incl. expiry and refunds |
| 9 | Ad previewed, bought, scheduled, displayed, expired; unpaid never serves | Met (demo) | campaign tests; unpaid `servable False`, paid+activated `True` |
| 10 | Refresh/reconnect/repeat preserves state | Met | orders, campaigns, conversations, quest progress, avatar and house edits read back after restart or reload |
| 11 | Text works without microphone; voice/app fallbacks usable | Met | text always available; merchant replies are captions only (speech synthesis removed); `/speak` reports `available:false` without a provider |
| 12 | Desktop/mobile usable within measured budget | Partial | desktop measured: 60 FPS on GPU, crowd E2E 100 bots at 60.3 FPS (`docs/evidence/slice/e2e-zoom-green.log`). Touch controls work (`e2e/touch.spec.ts`), but there is no mobile frame-rate floor yet (decision D14) |
| 13 | Blender projects open with assets/textures; rigs/materials/animations editable | Met | district, M0 and slice `.blend` files; K1 rig with idle/walk/run/talk; K2 house and K3 product kits; validation 12/12 and 7/7 |
| 14 | Export workflow produces working assets, clips, colliders, metadata | Met | GLB chunks + manifest with markers, plots and obstacle heights (B2); runtime loads them (`e2e/products.spec.ts` checks the K3 kit and manifest are served) |
| 15 | Re-running generation/export preserves hand-edited content, no duplicates | Met | M0 rebuild idempotent (identical GLB size); automation only touches `NERVIX_MANAGED` |
| 16 | Editing a building and re-exporting preserves merchant, NPC, apps, orders, campaigns | Met | house colour + sign edited in Blender and re-exported (8 assets, 12 markers); merchants 4 / orders 3 / campaigns 3 unchanged (PROGRESS.md) |
| 17 | New merchant gets a prepared property without Blender; new template via documented export | Met | provisioning uses plot data; nine K2 house variants; `BLENDER_GUIDE.md` documents the template workflow |

## Still open

- **Visual fidelity** (plan of record V2–V5, `docs/architecture/world-platform.md` section 10.0): the A01 arrival is judged 49.0% against its reference with the weighted rubric (`docs/art-direction/a01-rubric.md`). This is outside §17 but part of DONE.
- **Mobile frame-rate floor** for criterion 12.
- **Keys for live services:** NervixPay credentials, `RESEND_API_KEY` and an agent model provider are set per environment. The public demo runs without them by design.

## How to reproduce

```sh
# backend + database
createdb -h /tmp nervix_world
for f in server/db/migrations/*.sql; do psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1 -f "$f"; done
node server/seed/demo-merchants.mjs | psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1
DATABASE_URL="postgresql:///nervix_world?host=/tmp" PORT=8787 node server/src/index.mjs

# client
cd app && pnpm install && pnpm dev

# checks: unit tests, then the browser suite (recreates its own test database)
(cd server && pnpm test) && (cd app && pnpm test && pnpm e2e)
```

Then: Enter the city → sign in → walk to a merchant house → talk to the merchant → ask about a product → order → Pay (demo) → Fulfil → Refund.
