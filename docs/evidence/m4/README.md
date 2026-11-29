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

A bad value stops the server at startup (`DeedConfigError`). A hold is never extended by holding again; an expired hold frees the plot,
detaches the draft house (kept) and is swept on the next read or hold.

## Tests

- Server: migration 025 (`deed-migration.integration`), config, slugs, authorizers (`deed-authority`, `deed-draft`), holds and races
  (`deed-holds.integration`), publish/unpublish, revocation closing the shop and merchant on grant (`deed-publish.integration`),
  the route-to-authorizer map (`route-authority.test`), the E2E fixture (`deed-e2e-fixtures.test`).
- App: `net/api/deed.test.ts`, `net/api/world.test.ts`, `world/constructionSites.test.ts`, `features/deedWizard/deedModel.test.ts`,
  `features/discovery/deepLink.test.ts`.
- E2E: `e2e/deed-flow.spec.ts` (this evidence); `e2e/world-houses.spec.ts` now expects `slug` and `stage` on directory entries.
