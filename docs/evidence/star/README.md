# Open-source badge and Star link

Owner request: show the open-source link in a corner, with a Star the visitor can use instantly.

- `01-landing-desktop.png`: landing card footer (mocked count 1.2k).
- `02-world-desktop.png`: world, bottom-right corner (desktop).
- `05-world-desktop-door.png`: at a door the desktop badge lifts above the whole door pad (turn buttons, Run, Enter); the review found the first lift (62px) overlapped the turn buttons.
- `03-world-phone-portrait.png`, `04-world-phone-landscape.png`: icon-only chips under the Seals pill, above the name chip (mocked count 42).

Facts:
- Star opens https://github.com/DansiDanutz/Nervix-Game in a new tab (`rel="noopener noreferrer"`). A site cannot star for a visitor without GitHub OAuth, which is not added.
- The count comes from `GET /api/meta/repo` (server fetches api.github.com, 15 min cache, 3 s timeout, generic User-Agent, last good value on failure, `NERVIX_REPO_URL` override). The browser never contacts GitHub; CSP unchanged.
- Screenshots come from `app/e2e/repo-badge.spec.ts`, which mocks the route and checks bounding boxes against the HUD, pad, menu, chat and name chip.
- The Menu button sits under Run on phones; that is an older layout issue the badge does not touch.

## Verification at the merged HEAD (origin/main 012dd3d merged in)
- Typecheck (`pnpm exec tsc --noEmit`): clean, exit 0.
- App unit suite (`pnpm test`): 935 tests, 935 passed, 0 failed.
- Server suite (`node --test test/`): 996 tests, 996 passed, 0 failed.
- Full GPU E2E: 104 passed, 3 skipped, 0 failed (107 tests, 11.6 min). One earlier full run had 103 passed and 1 failed: `controls.spec.ts` "holding Q or R for 1 s turns about ±1.8 rad" (0.456 rad off against a 0.3 tolerance). That spec is timing-sensitive under load, is not touched by this branch, and passed 3 of 3 alone and in the clean full rerun.
