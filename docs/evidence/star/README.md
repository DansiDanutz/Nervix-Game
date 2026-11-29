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
