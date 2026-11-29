# M4 Deed flow: evidence

Captured by `app/e2e/deed-flow.spec.ts` against the real `NODE_ENV=test` server and a throwaway database
(E2E-only fixture `server/seed/fixtures/deed-e2e.mjs`: member `usr_deed` with a membership trial row,
unverified merchant `mer_deed` with no house, and a Business passport that is ready and waiting in the admin queue).

| Shot | What it shows |
| --- | --- |
| `01-wizard-held.png` | The Deed wizard after holding `slot-14` and saving the name, interior and welcome: the server's hold expiry (48 h TTL) and each step's state. |
| `01b-wizard-blocker.png` | Step 5 before approval: the server's `publishBlocker` (`unverified_merchant`), shown in plain words; **Open my shop** is disabled. A direct `POST /houses/:id/publish` is also refused with 403. |
| `02-scaffold-coming-soon.png` | A second player's view of `slot-14`: the scaffold and the "Coming soon" sign that `<ConstructionSites>` draws from `GET /world/houses` (stage `construction`, no merchant name). |
| `03-wizard-open.png` | After the admin approved the passport in the queue, the owner opened the shop: stage `open`, deep link `/h/deed-lamp-shop`. |
| `04-open-shop-inside.png` | The second player reloaded, walked to the `slot-14` door ("Enter Deed Lamp Shop"), pressed E and is inside the open shop (welcome line and listing from the draft). |
| `05-deep-link.png` | `/h/deed-lamp-shop` opened directly: the player lands inside the same shop. `/h/no-such-shop` shows "No open shop has this address." |

## Business defaults (server config, `server/src/deed-config.mjs`)

| Default | Value | Override (env) | Bounds |
| --- | --- | --- | --- |
| Plot hold TTL | 2880 min (48 h) | `NERVIX_PLOT_HOLD_TTL_MINUTES` | 1..10080 |
| Hold/release rate limit burst | 3 | `NERVIX_PLOT_HOLD_BURST` | 1..100 |
| Hold/release refill interval | 200 s per token | `NERVIX_PLOT_HOLD_INTERVAL_SECONDS` | 1..3600 |
| Re-hold cooldown (same member, same plot) | 1440 min (24 h) | `NERVIX_PLOT_HOLD_COOLDOWN_MINUTES` | 0..10080 (0 = off) |
| Open-shop standing re-check | at most every 60 s, on directory reads | `NERVIX_SHOP_STANDING_SWEEP_SECONDS` | 0..3600 (0 = every read) |

A bad value stops the server at startup (`DeedConfigError`). A hold is never extended by holding again; an expired hold frees the plot,
detaches the draft house (kept) and is swept on the next read or hold. A hold that ends (released or expired) puts that plot on cooldown
for that member only, so release + hold cannot renew the window; any other member may take the plot at once.

## Review fixes (R1-R9, `server/test/deed-review.integration.test.mjs`)

| # | Severity | Fix |
| --- | --- | --- |
| R1 | high | A never-opened house needs its owner's live hold to publish, wherever it stands (`placementOf`, re-checked under lock in `publishHouse`). Only a house that opened before (`published_at`) reopens without one. A provisioned, never-opened house on a non-street plot moves onto the street plot its owner holds. |
| R2 | high | `allocateHouse` never takes a street plot (`NOT pl.street`); street plots are taken only through a hold. |
| R3 | medium | `POST /houses/:id/unpublish` runs `authorizeHouseClose` (ownership only), so an owner can always close. Open shops published through the route are re-checked (membership, approved passport, qualifying offer) by the standing sweep before directory reads, and closed (audited `house.close`, cause `membership_lapsed` / `passport_required` / `offer_unqualified`). Legacy seeded houses (`published_by` null) are not swept. This departs from the plan's "unpublish through authorizePublish" on purpose. |
| R4 | medium | The draft route runs `checkFeaturedListings` like the live profile route. |
| R5 | medium | A construction site's slug is null in `/world/houses`, and `/world/houses/:slug` resolves only open shops. The owner still sees the draft address in `/me/deed`. |
| R6 | medium | Cooldown table `plot_hold_cooldowns` (migration 025); a re-hold inside it is `409 hold_cooldown`. |
| R7 | low | A hold attempt sweeps expired holds in its own transaction and waits for locked rows (no `SKIP LOCKED`), and reads only unexpired holds. |
| R8 | low | `window.__nervixConstruction` is written by each mounted scaffold group (part count, painted sign text, visibility); the E2E asserts it. The fixture clears the member's leftover house, hold and cooldown, so a re-run starts clean. A pixel-level check of the sign is still not automated; the screenshot is the visual evidence. |
| R9 | low | After approval the draft cannot change the shop name or address (`409 name_locked`), so a shop opens under the name the admin approved. |

## Tests

- Server: the review findings (`deed-review.integration`), migration 025 (`deed-migration.integration`), config, slugs, authorizers (`deed-authority`, `deed-draft`), holds and races
  (`deed-holds.integration`), publish/unpublish, revocation closing the shop and merchant on grant (`deed-publish.integration`),
  the route-to-authorizer map (`route-authority.test`), the E2E fixture (`deed-e2e-fixtures.test`).
- App: `net/api/deed.test.ts`, `net/api/world.test.ts`, `world/constructionSites.test.ts`, `features/deedWizard/deedModel.test.ts`,
  `features/discovery/deepLink.test.ts`.
- E2E: `e2e/deed-flow.spec.ts` (this evidence); `e2e/world-houses.spec.ts` now expects `slug` and `stage` on directory entries.

## Final verification (after merging origin/main `581a254`, merge commit `90a7d66`)

| Check | Result |
| --- | --- |
| `pnpm exec tsc --noEmit` (app) | clean, exit 0 |
| `pnpm test` (app unit) | **874 passed, 0 failed** |
| `node --test --test-timeout=90000 test/` (server) | **985 passed, 0 failed** |
| `run-e2e.sh` (full GPU E2E) | **95 passed, 3 skipped, 0 failed** (9.5 min), including `deed-flow.spec.ts` |

The first server run after the merge reported 985 passed and 1 failed: `passport-e2e-fixtures.test.mjs` (an M14 test, not changed on this
branch) saw "terminating connection due to administrator command" after its test ended, when `dropdb --force` ran under load. The file took
7.3 s in that run, against 1.0 s alone. It passed alone and in a full rerun (985/985), so it is a load-dependent teardown flake, not a regression.
`02-scaffold-coming-soon.png` is refreshed from this run.

Before the merge, after the review fixes: E2E 85 passed, 3 skipped; server 985 passed; app 827 passed.
