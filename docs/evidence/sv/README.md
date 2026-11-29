# Starting-version gaps: evidence

A recorded walkthrough of the starting version (sign up, character, demo Merchant membership, Business Passport, deed wizard plot hold, scaffold, open shop, enter, /h/:slug) found the bugs below. Every rule is enforced on the server; the client only reflects it.

## Bugs and fixes

| Bug | Problem | Fix |
|-----|---------|-----|
| B1 (blocker) | A new merchant could not reach a ready passport: listing routes returned 403 `unverified_merchant`, yet the passport's offer step needs one of the merchant's own listings. | A merchant with a paid or trial Merchant membership and a passport in progress may create DRAFT listings and the builder they need. Drafts stay hidden from the world, /h/, search and other users' API until the merchant is verified and the house is published. Users without a membership still get 403. The passport panel drafts a first listing. |
| B2 | After passport approval, boot-time `POST /merchants/provision` auto-allocated slot-01 with no hold, so the deed wizard skipped the plot choice. | In the deed-flow era provisioning never allocates a plot for a merchant without a house; the wizard's hold owns allocation. The membership panel no longer fires the red 403 provision call for an unverified merchant. |
| B4 | After approval the shop name was locked to the personal display name and the wizard only said "Something went wrong". | The shop name is the passport's business name (asked in the passport panel). The wizard says: "Your shop name is locked to your verified business name: X. Contact support to change it." The name can no longer be raced or changed after the admin read the queue (review version covers the business name; the deed draft store re-checks the lock under row locks). |
| B3, B5 | No scaffold after a hold and no door prompt after "Open my shop" until a reload. | The world houses refresh after hold, publish, unpublish and release; a failed refresh keeps the doors already drawn. |
| B6 | Local avatar stayed teal after saving Burgundy. | Already fixed on the AV1 avatar base (PR #26). The starting-journey E2E now proves the player wears Burgundy live and after a reload. |
| Console | `_cacheIndex` error and many "unmount a root while React was already rendering" warnings. | `_cacheIndex` was fixed by PR #26 (avatarMixer). The root-unmount warnings came from in-world labels; they are now placed through `WorldLabel` and labels keep their near fade after a remount. The starting-journey E2E fails on any page error or root-unmount warning, and webgpu-places no longer allows them. |
| Interior | The shop interior was very dark. | Stronger ceiling and counter lights bring it to a readable level without changing colours or tone mapping. |

## Evidence

Screenshots in this folder come from the starting-journey E2E (sign-up to open shop, no reload, no direct DB write): 01 burgundy saved, 02 merchant membership, 03 passport ready, 04 scaffold without reload, 05 shop open, 06 door prompt without reload, 07 inside the shop, 08 deep link.

## Final verification (after merging origin/main, 92 route keys)

| Check | Result |
|-------|--------|
| Typecheck (`pnpm exec tsc --noEmit`) | clean |
| App unit suite (`pnpm test`) | 957 tests, 957 passed, 0 failed |
| Server suite (`node --test test/`) | 1014 tests, 1014 passed, 0 failed |
| Full GPU E2E (Playwright, WebGPU) | 108 tests: 105 passed, 3 skipped, 0 failed |
