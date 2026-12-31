# Nervix World — progress

Maintained after every meaningful milestone. Read this first when resuming.
Omit secrets. Record evidence, not intentions.

## Environment (verified 2026-11-28)

| Capability | State | Evidence |
|---|---|---|
| Repo workspace | ready | `~/Sandbox/deepseek-harness-workspace/nervix-world` (main checkout); feature work in sibling worktrees |
| Remote | `origin` → github.com/DansiDanutz/Nervix-Game | `main` at `daa3700`; PRs #1–#3, #5, #7–#11 merged; no CI or branch protection, so checks run locally |
| Licence | AGPL-3.0-only | `LICENSE` (GNU AFFERO GPL v3, 34523 bytes) |
| Node.js | v26.13.0 | `node --version` |
| pnpm | 10.32.1 | `pnpm --version` (needs `--store-dir` inside the workspace; the global store is outside the sandbox) |
| Blender | 5.3.0 installed | `blender --version` → 5.3.0; `bpy` 5.3.0; glTF export available |
| Reference images | present | the canonical 23-PNG set in `assets/references/` (A01–A18, an alternate A18 sheet and the original ref1–ref4), hashes in `SHA256SUMS` |
| Postgres | 16.15 at /tmp:5432 | dev `nervix_world`, demo `nervix_world_demo`; migrations 001–019 |
| NervixPay | live adapter verified; demo by default | `09ef5b9`: live link created, signed `payment.paid` verified end to end; credentials live in `~/.config/nervixpay/`, not git |
| Email | Resend, from nervix.space | sends when `RESEND_API_KEY` is set, otherwise a labelled `devCode` |
| Public demo | live | https://world.nervixpay.live, launchd + Tailscale Funnel, deployed from `12aaa77`; see `DEPLOY.md` |

## The round square, a walkable first version (2026-12-30, draft #146, not merged)

`/?view=square`, DEV only: the A01 round square around the approved café corner, with today's casino front at its head and 13 house plots. The live district is unchanged and the real build holds none of its files. Evidence: `docs/evidence/round-square/`.

- **Played** in a browser (`round-square-walk.spec.ts`): arrival, the fountain, all three Lost Seals, a house door and the casino door.
- **Measured** on the Studio's GPU (`round-square.spec.ts`), WebGPU and WebGL, at 1600×900, 390×844, 844×390 and 1180×820 with touch: 59.9 fps in all eight. The three touch sizes are emulated; no phone was used. 59.9 is the display's cap, so it says nothing about a phone's GPU.
- **Sizes:** full 9.6 MB before walking, 18.3 MB in all, about 325 MB on the GPU; light 4.0, 9.0 and about 161 MB. Touch devices get the light one, whatever the page's width.
- **Open:** house backs are blank walls, the hills are plain, `street_arch` has no place, and the casino's new shape is the owner's choice.

## Browser suite repaired (2026-12-30)

The full suite on unchanged `main` (`0f275c4`) had 10 failures of 187. Causes and state are in STATUS.md. Three were game bugs (steering cut short by a HUD item, a merchant name in the source, dust in the sight line), five were tests or set-up overtaken by accepted changes, and two are the first-frame clarity gates.

- The clarity drop was traced by measuring the first frame at `a9c2179`, `224226c`, `b74d1d5` and `f08b7a6`, then with the old square on today's code (both gates pass) and without dust (no difference).
- What was left of it was the lantern's colour, not the baked light: swapping single materials of the square for the earlier ones, only the lantern's emissive colour brought `buildings` back. By day it sat just over the bloom's threshold. A unit test now checks the shipped square's lamps against that threshold.
- Daytime lamp and window glow is capped at the accepted strength; Festival Night keeps the brighter export. Before and after: `docs/evidence/e2e-2026-12-30/`.

## The Market Corner, W7 (2026-12-06)

The owner asked for a place where anyone can watch the free market tips SemeOS writes, plus a market summary, and chose three things: a public page for guests and the in-world spot for players; an open-air corner now; a 4-hour refresh. Six PRs, in the order the plan of record requires. Each was verified by the lead on its own branch merged with `main`, and merged after CI and `danslab-workflow qa-check`:

- **#125 Work order.** W7 in section 10.0, the `GET /market` row and threat T31 in `docs/architecture/world-platform.md`.
- **#127 Contract.** `shared/contracts/market-room.json`, version 1, frozen. It holds:
  - the payload caps: 14 text fields and 5 lists;
  - the refresh and tips hours, and the disclaimer;
  - the corner's placement: a 2.4 × 1.5 m screen at x 32.45, z -2.6 facing south, with four stools.
  Its 17-test check covers colliders, doors, the guide's talk radius, the walkers and the arrival camera.
- **#126 `GET /market`.** `server/src/market-feed.mjs` and `market-sanitize.mjs` read four keyless public sources once at boot and then each on its own schedule (the tips every 30 minutes since 2026-12-06, the market data every 4 hours): the SemeOS tips history, alternative.me Fear & Greed, CoinGecko global and simple price.
  - **Fetching:** an 8 s deadline, no redirects, byte caps, one refresh at a time, and the last good value kept per source with `stale: true`.
  - **Sanitising:** only named fields are copied, and the tips' personal briefing is never read. Control characters and invisible characters are stripped, combining marks are capped, and every text and list is capped.
  - **The route:** public and rate-limited, with `public, max-age=300` caching that never runs past the tips' expiry.
  - **Review:** an independent security review found no critical or high issues, and its one medium and three low findings were fixed. `server/test/market-contract.test.mjs` pins the server's caps to the contract.
- **#128 The corner.**
  - The screen and stools are drawn in code and mount only after the player leaves the spawn.
  - Sit with E, read with E or a click on the screen.
  - A notes panel and a seated card.
  - A public `#market` page from the landing page's "Market Corner: today's free tips" link.
  - A strict client parser re-checks every cap.
  - New E2E: `e2e/market-corner.spec.ts`.
- **#129 Announce.** A town guide tip and a Handbook chapter. The chapter ends with the 1000-stars promise.
- **This PR.** The README section with the star call, PROGRESS, STATUS, and W7 marked done.

Open after W7:
- **SemeOS hasn't published tips since 3 Dec 20:50Z,** so the corner shows the latest brief labelled as expired.
- **The WebGL first-frame clarity gate is flaky on `main` too** (4 of 8 runs passed). Walkers' contact shadows cross `groundFar` at a timing-dependent moment. The fix (hold the walkers still for the capture, or mask them) needs a decision from the gate's owner.
- **A Blender room is the owner's call at 1000 stars.**

## More to read and do in the square, and phone and input repairs (2026-12-06)

Seven PRs, each verified by the lead on its own branch merged with `main` (tsc, `pnpm test`, the script tests, check-world and the related E2E specs run one at a time) and merged after CI and `danslab-workflow qa-check`:

- **#117 The Handbook catches up.** Two new sections, *Around the square* (emotes, walking tours, the fountain wish, the townsfolk, the notice board) and *Keepsakes* (the journal, postcards, the tally). 2,041 to 3,263 words, each chapter checked against the module it describes; a 260-word cap per chapter.
- **#118 A livelier square.** Townsfolk lines 96 to 128 (a fourth per topic per role); guide tips 14 to 23 (F, M, 1 to 4, the wish, the Tally, Walks, Notices, Esc, E); `world/landmarkTrivia.ts` with three facts and a riddle for each of the seven landmarks. The plaque card shows the day's fact ("Did you know?"); the guide's card offers the day's riddle, its answer folded away.
- **#119 Explorer firsts.** Twelve small first-time acts (the four emotes, a fountain wish, the map, a walking tour, the notice board, photo mode, a postcard kept, a door off the square, a word in the chat), kept in this browser (`nervix.explorerFirsts.v1`, a strict reader), shown in a menu panel and a short "A first: ..." toast. Nothing is recorded on arrival; it grants nothing.
- **#120 The fountain card fits a phone after a wish.** It was cut by 42 px (31 after #118) at 390x844; the reply now takes the fact's room on an upright phone.
- **#121 The guide's card clears the name chip on a phone on its side.** #118's riddle had grown it over the chip at 844x390; the riddle folds away there.
- **#122 Phone layout.** The journal notice no longer covers the chat field; the compass caption shows at 375 px and narrower; Appearance, Privacy, Controls, Membership, Business passport and Build a shop fit the phone sheet with Close in reach; the side column scrolls an opened panel into view.
- **#123 Input and route repairs.** Opening the chat now stops a click-to-move walk (the cause of "typing w moves the avatar": the spec's setup click had become a walk order in #106). The salon walk in `player-chat.spec.ts` takes the lane between the reception desk and the alcove pier, which #107's spawn move had put in the way; the collision itself is unchanged.

Open, seen on unmodified `main` during this work and not changed here: `touch.spec.ts:99` (the OpenPoker Exit pad never appears), `mouse-steer.spec.ts:177` (0.41 to 0.46 rad against about 0.51), and the `world-houses` fixture-name scan, which finds "OpenPlayers" in five casino files; one, `salonDetailsModel.ts:24`, paints the fixture merchant's name on the sign when the house name is missing, and the hostess's "OpenPlayers chips" lines are copy for the owner to decide. The new salon route passed 13 of 14 runs; one stall at (6.55, 4.7) is unexplained.

## The casino salon: candlelight (2026-12-05)

On `feat/casino-salon-design-6`. Client-side only (no GLB change). The layout is in `app/src/scene/salonGlowModel.ts`, which is pure and unit-tested, and `SalonGlow.tsx` renders it:

- **Flame halos.** Each of the 42 chandelier candles and 5 hall lanterns gets a soft glow that flickers. Each flame mixes three sines with its own phases, so no two pulse together. A test reads the salon GLB itself: every halo must sit on an `oc_candle_glow` or `oc_lantern_glow` flame, and every flame in the hall must have a halo. The corridor lanterns past the spade doors are left out.
- **Ceiling pools and wall scallops.** Each chandelier casts a warm pool on the plaster above it, kept inside its coffer. Each lantern throws a scallop of light up and down the wall behind it.
- All three layers are additive instanced meshes that write no depth. Halos turn to face the camera each frame, and everything holds steady when reduced motion is on. The glow is subtle on the sunlit west wall and clearest on the shaded east and back walls.
- Evidence: `docs/evidence/casino-salon-6/before-*.png` and `after-*.png`.

## The casino salon: dust in the sunlight and champagne on the tables (2026-12-05)

On `feat/casino-salon-design-5`. Client-side only (no GLB change). The layout is in `app/src/scene/salonAirModel.ts`, which is pure and unit-tested, and `SalonAir.tsx` renders it:

- **Dust motes.** 64 motes per west window drift and glint inside the sun shafts. A test pins the shaft geometry to `salonLook.sunPatch`, so the motes sit in the same light as the floor patches. Each mote sways and bobs at its own pace and stays put when reduced motion is on. They are one instanced mesh of quads turned to the camera each frame, because the WebGPU renderer draws `THREE.Points` one pixel wide at any size.
- **Champagne.** A lathe-turned coupe of champagne stands beside every other seat at both poker tables. The alcove card table has a foil-necked bottle and two coupes. Tests keep each glass on the felt and clear of the chip stacks, the dealer button, the cards and the other glasses.
- Evidence: `docs/evidence/casino-salon-5/before-*.png` and `after-*.png`.

## The casino salon: oil paintings and a dressed roulette wheel (2026-12-05)

On `feat/casino-salon-design-4`. Client-side only (no GLB change). The layout is in `app/src/scene/salonArtModel.ts`, which is pure and unit-tested. `salonArtPaint.ts` paints the canvases, and `SalonArt.tsx` renders them:

- **Oil paintings.** Two gilt-framed canvases, each under a brass picture light with a warm wash, both painted once from a fixed seed and finished with brush strokes and varnish:
  - "Still life with a winning hand" (cards, goblet and chips on red velvet) on the entrance wall, west of the door.
  - "The harbour at dusk" on the back wall under the gallery, behind the roulette.
  Tests keep both clear of the door, the columns, the corner urns, the stair flights, the loggia sills and the gallery floor. A painting on the east side of the entrance wall was tried and dropped, because the column at x 4.5 hides it from almost everywhere.
- **Roulette wheel.** A painted single-zero number ring inside the Blender pockets, an ivory ball resting on 17, and chip stacks on the rim in front of each stool. A test checks that every pocket's fixed paint matches its number's red, black or green. The pockets count counter-clockwise, so the wheel is a mirror image of a real one.
- `chipStacks` now takes a placement (distance and surface height), so the roulette reuses the poker tables' stacks.
- Evidence: `docs/evidence/casino-salon-4/before-*.png` and `after-*.png`.

## The casino salon: house sign, crest, table hands and loggia views (2026-12-05)

On `feat/casino-salon-design-3`. Client-side only (no GLB change). The layout is in `app/src/scene/salonDetailsModel.ts`, which is pure and unit-tested. `salonPaint.ts` draws the canvas textures, and `SalonDetails.tsx` renders them:

- **House sign.** The blank board over the OpenPlayers door now shows the merchant house's name in gold serif on burgundy, between two spades. The name is tidied and capped at 24 characters, and the sign shows "OpenPlayers" when the house has no name. It follows the house when its owner renames it.
- **Crest banner.** A velvet banner hangs above the sign on a gold rod. It shows a ring of the four suits around a spade, with "MMXXVI" beneath. It sits clear of the alcove arch.
- **Table hands.** Five community cards lie face up on each poker table and on the alcove card table. Every seat has two chip stacks, with heights and colours fixed by a hash of table and seat, all drawn as one instanced mesh. Each poker table also has a dealer button. Suits are drawn as paths, so they don't depend on system fonts.
- **Loggia views.** The three upper loggias on the entrance wall now show their own stretch of the city panorama at gallery-height horizon, instead of dark walnut. The panorama was widened to 48 m so that no two openings repeat.
- Evidence: `docs/evidence/casino-salon-3/before-*.png` and `after-*.png`.

## The casino salon: ceiling, table lamps and a view of the city (2026-12-05)

On `feat/casino-salon-design-2`. Three client-side additions on top of the Blender salon (no GLB change), laid out in `app/src/scene/salonDressing.ts` and drawn by `SalonDecor.tsx`:

- **Coffered ceiling.** Gold ribs and recessed panels on the flat plaster. The grid follows the chandeliers, so each one hangs in the middle of a coffer, and a test checks this against the manifest. Ribs are one instanced mesh and panels one merged mesh.
- **Table lamps.** A brass pendant with a burgundy shade hangs over each poker table at 2.55 m, above standing players. The warm pool on the felt and floor is additive and painted on, so it uses none of the interior light budget.
- **A view of the city.** The west windows and the three gallery arches showed flat glow panels. They now show one painted golden-hour panorama: sky, hills, rooftops, domes, bell towers and cypresses, drawn once on a canvas from a fixed seed. Each opening shows its own stretch of the panorama. The skyline lines up from window to window, and the arches use a higher horizon because they look out from the gallery.
- Evidence: `docs/evidence/casino-salon-2/before-*.png` and `after-*.png`.

## The casino hostess checks OpenPlayers chips (2026-12-05)

On `feat/casino-hostess-chip-check`, on top of the interior redesign. The hostess at the reception desk now checks the player's OpenPlayers chips before the poker tables open:

- Server: `GET /casino/entry` (`server/src/routes/casino.mjs`, `server/src/casino-entry.mjs`) decides from the session alone: `sign_in`, `short` (with the shortfall) or `admitted`. Rate limited per client. Minimum and demo stack come from `OPENPLAYERS_ENTRY_MIN_CHIPS` / `OPENPLAYERS_DEMO_CHIPS` (defaults 1000 / 5000), validated at startup.
- **Demo only.** OpenPlayers (DanGG, dangg.live) has no endpoint that reports a Nervix World player's chips and no account link, so every signed-in player reads as 5,000 demo chips and the hostess says "demo chips". A live adapter needs from DanGG: a server-to-server balance endpoint, its credential, and the Nervix World ↔ DanGG account mapping; it replaces `readChips` only.
- Client: the hostess checks once on arrival in the salon and again when a refused player walks back to the desk; she speaks the server's answer (`app/src/scene/receptionDesk.ts`). A poker seat opens only after an `admitted` answer; otherwise the player is told to check in at reception. Malformed or contradictory answers count as "can't check", never as admission.
- The table app keeps its own sign-in and chip handling; this check is the world's front door, not a replacement for it.

## The casino interior, lit and staffed (2026-12-05)

The OpenPlayers Casino salon looked flat and cramped in the game, unlike its Blender render. Fixed on `feat/casino-interior-redesign`:

- **The first view is the hall.** The salon spawn moved from the entrance (0, 6) to beside the reception desk (-0.6, 2.8), and the salon's walls now stop the camera boom, so the camera no longer starts back inside the entrance arch (`openpoker_salon.py`, `salonLook.ts`, slice rebuilt; arrival outputs unchanged).
- **The sun gets in.** Window glass, glow panes and light fittings no longer cast shadow maps, the sun's shadow camera spans the hall, fill light is lower, and the window panes glow at 1.4 instead of 3.5. Warm light shafts and floor patches fall from the three west windows (`SunPatches.tsx`), and daylight shows through the entrance.
- **A hostess at the reception desk.** The AV2 `a13_merchant` figure stands on the manifest's reception spot, faces the entrance and greets a player who walks up (caption only; she checks nothing yet).
- **The plaza exit sign** no longer fills the screen near the door.

Evidence: `docs/evidence/casino-interior/before-*.png` and `after-*.png` (GPU, `PW_GL=metal`). Open: the hostess does not check a balance yet (needs a server-side balance source and a rule); the WebGPU `webgpu-places` spec fails on `main` too (WGSL "structures must have at least one member").

## Things to do in the square, and the server's limits (2026-12-02, afternoon)

A second run the same day merged #80 to #98, each small, tested and merged on its own with CI green and a commit-bound QA record. Client changes passed the app's type check, unit tests and their own E2E specs on `PW_GL=metal`; server changes passed the server suite and an independent review.

**What a player gets**

- **The landing page says what there is to do** in the square (#81).
- **Landmarks carry a plaque** to read on F (#86), and **a town map** opens on M (#88).
- **A town guide** stands near the spawn, out of the arrival frame, with 14 tips on E (#89). A new visitor is pointed to them once, and they are marked on the compass strip and the map, only once their figure is in the scene (#95).
- **Townsfolk have a third line** on every topic, 96 captions in all (#85), and **speech bubbles stop growing** at close range (#82).
- **A notice board** with a notice for each day and the open houses (#91).
- **A Tally in the Journal**, with a title for each finished line (#92).
- **Emotes on 1 to 4** and an emote bar; shell keys are no longer dropped mid-render (#93).
- **A wish at the fountain**, one reply a day (#96).
- **Walking tours** between the landmarks (#97).
- **On a phone, everything in the side menu can be reached**: the Menu button, the Handbook, the Journal, the map and the notice board sit in one sheet clear of the chat field, and a faded world label no longer takes taps (#98).
- The Handbook and `docs/CONTROLS.md` cover plaques, the map, the guide's tips and the notice board (#94).

**What the project gets**

- **Request bodies are bounded** at the API, with an arrival-time limit (#83), and **open connections are capped** at the API and in the demo proxy (#90).
- **Client integers outside int4 are refused** before they reach the database (#84).
- **The stale avatar and casino-stairs specs are repaired** (#87).

**Open**

- `first-frame-quality` on WebGL still fails its clarity gate on `main` (`groundFar`); no baseline was changed.
- `street-walk` flakes, and `starting-journey`'s `expectWearing` stays red until the M2 decision.
- On a phone: the journal's "added" notice draws over the chat field, the compass distance caption is dropped at 375 px and below, and panels are tight on short screens.
- The Handbook does not yet cover emotes, the Tally, the wish or walking tours.
- The demo proxy has no upstream timeout; `/builders` answers an error with status 200.

## World content and foundation fixes (2026-12-02)

One working day, 22 pull requests merged (#58 to #79), each with CI green and a commit-bound QA record. Built by a lead session with subagents, each in its own checkout; every subagent's work was reviewed, rebased and re-verified by the lead before its PR.

**What a player gets**

- **The square no longer freezes on entry** (Q1-rest, #58). Shaders compile before the first draw while the page stays live. Longest frozen frame at a 4x slower CPU: 2683 ms to 650-850 ms on WebGPU, 1100 ms to 570-730 ms on WebGL. Gated by `e2e/first-draw-stall.spec.ts`; numbers in `docs/PERF.md`.
- **Landmarks and a guide worth opening** (W1, #61). Seven landmarks with stories, placed from the Blender export at run time, never from client constants. The guide lists them with a bearing from where the player stands.
- **The Lost Seals can be played** (W1, #60, #61). It could not: the guide was empty, no seal could be collected, the old client never reported a step, and on a fresh database the first save failed on a foreign key. `e2e/lost-seals.spec.ts` now walks a new visitor from the fountain to the third seal.
- **A seal to find with your eyes** (#64): a gold medallion hovers where the next seal waits.
- **A second story for every place** once the quest is finished (#70).
- **Townsfolk with voices** (W2, #63): 64 caption lines across four roles, spoken when the player walks up; and every second line points the way to the quest's next step (#65).
- **The Traveller's Handbook** (W3, #67): a searchable in-game guide, 1,892 words, its facts pinned to the code in tests.
- **A compass strip** (W6, #72) that marks landmarks and the quest's destination as the player turns.
- **Postcards** (W5, #73): a photo mode that saves a captioned PNG; nothing leaves the browser.
- **A traveller's journal** (W4, #69 contract, #71 server, #75 client): the landmarks a player has found, with their stories, kept per user on the server behind a security-reviewed, rate-limited route.
- **A shopkeeper that states real prices** (#77): the offline assistant said "350 EUR" for 3.50; it now words prices from minor units and answers what is sold, what something costs and what is cheapest, from the catalogue only.
- **The merchant workspace shows prices, not minor units** (#74).

**What the project gets**

- **CI can fail on a failing server test** (#68). It could not: the step piped into `tee` under a shell without `pipefail`. A green run on `main` had `fail 4` in its log, and one of the four had failed in all 97 CI runs since CI began. Those four are fixed (#62, #66); the server suite's log is now truly green.
- **Strict CI then surfaced two more intermittent failures**, both real. One was a teardown race in the test database helper, fixed for every test file (#78). The other was a lost-update race in the server: two quick messages to a merchant's assistant could overwrite each other (#79, database-reviewed).
- **A full browser run on `main`**: 116 passed, 10 failed, 3 skipped. Two of the ten came from this day's features and are fixed (#76); the rest are listed in `STATUS.md`.
- **Plan of record**: W1 to W6 added (#59).

**Evidence**: each PR's description and QA record; `docs/evidence/q1/first-draw-stall-*.json`.

**Open** (see `STATUS.md` for the full list):

- `first-frame-quality` on WebGL fails its clarity gate on `main`, and the WebGPU one is marginal. Both predate this work (they fail on `84797e8`); not fixed here.
- The shadow pass is still built on the first drawn frame (Q1-rest).
- In progress in other checkouts when this was written: a request body size limit (security-reviewed, fixes being applied), money amounts beyond what the columns hold, world labels that can cover the menu and a phone menu that cannot be tapped open, emotes, and the avatar and casino-stairs specs left red by the visual steps.

## Walk, pool and mouse steering (branch `fix/walk-sky-mouse-steer`, 2026-11-29)

This branch answers Dan's demo report.

- **Uneven walking.** Walking now advances on the presented frame time. The camera follows a lag-free pivot, and the boom eases in ahead of walls instead of snapping. Collision moves the player to the contact. On first visit the arrival GLB is preloaded at the gate, and walking is held until it has drawn.
- **Red, dark and flickering "middle weather".** This was the fountain pool on WebGPU Ultra: SSR was alpha-blended using its hit distance. It is now additive, and the pool writes depth.
- **Mouse steering.** New, on by default; see `docs/CONTROLS.md`.

Evidence, with before and after strips and walk numbers, is in [docs/evidence/ws/](docs/evidence/ws/README.md).

Verification:

- `pnpm test`: all tests pass.
- Full E2E with `PW_GL=metal`: 80 passed and 3 skipped. One street-walk red threshold was then corrected, and street-walk, mouse-steer, controls and route were re-run: 18 passed, 1 skipped.
- The first-frame A01 gates pass: WebGPU 0.2336 and WebGL 0.2365, both within tolerance. The baselines are unchanged.
- The crowd ran at 60.3 fps with 100 bots.

Open items:

- The WebGPU first-draw compile stall (5 s on the live demo) is now hidden behind the walking hold but not removed. No `compileAsync` precompile was added.
- The live demo still runs main and needs a redeploy.

## Issue 4 — camera recovery

Recovered eased movement and collision-aware zoom. Input listeners and zoom state belong to the keyed place canvas, not the document. The offline [walkthrough](docs/prototypes/Nervix-Walkthrough.html) and archived visual notes are prototypes, not game assets.

Verified in the recovery worktree with frozen app dependencies via `xs1000 run`: `pnpm test` passed 597/597; `pnpm build` typechecked and bundled 776 modules. Headless Chrome walked to the market in the offline prototype, entered, toggled overview and exited. The database-backed Playwright suite was not run: its setup recreates a PostgreSQL database outside the worktree.

## M3 memberships — server side (branch `feat/m3-memberships`, 2026-11-28)

Migration `024_memberships.sql` (lands before M2's 023; see the migrations README), plans as config (`membership-config.mjs`, validated at startup), membership state and level (`membership.mjs`, `entitlement.mjs`), the single signed webhook dispatcher with real status codes (`payments-webhook.mjs`), membership routes and the local demo adapter (`routes/memberships.mjs`), an opt-in public demo membership (`NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1`, default off, threat T24). Demo adapter only; live membership checkout is refused. Server suite: 792 tests, 0 failures, 0 skipped. Client: the Membership panel from the Menu (`ui/MembershipPanel.tsx`, `net/api/membership.ts`) and `app/e2e/membership.spec.ts`. Open: 025 merchant status and `ensureMerchant` (M4), grace/lapse job, campaign pay via the dispatcher, the NervixPay test-mode round trip. Details: `docs/architecture/world-platform.md` 4.1 and 10.

## M14-lite Business Passport — client (branch `feat/m14-passport`, 2026-11-29)

The "Business passport" menu panel (three steps, each with the server's state; the website token with DNS TXT and meta-tag instructions and a Check button; the first offer from the merchant's own listings; overall status incomplete, ready and waiting for approval, approved, rejected with the reason, revoked) and the admin "Passport queue" panel (approve, reject with a reason). Typed client with strict parsers (`app/src/net/api/passport.ts`), pure model (`app/src/ui/passportModel.ts`). Server additions: `GET /me/passport` (demo-disabled), the merchant's listings with the server's offer verdict in every owner response, and a test-only DNS zone file for the website check (`NERVIX_PASSPORT_TEST_ZONE`, `NODE_ENV=test` only). E2E `app/e2e/passport.spec.ts` (approve and reject paths), screenshots in `docs/evidence/m14/`. Server suite 895/0/0; app unit suite 736/0/0; full GPU E2E 77 passed, 3 skipped, 0 failed. Open: the publish step (M4), a re-check scheduler.

## M14-lite Business Passport — server side (branch `feat/m14-passport`, 2026-11-29)

Migration `026_business_passport.sql` (lands before 025; see the migrations README), the pure passport state machine (`passport.mjs`), the SSRF-guarded website proof by DNS TXT or homepage meta tag with a random per-passport token (`passport-address.mjs`, `passport-fetch.mjs`), the NervixPay account adapter (demo adapter in tests and demo runs; live lookup off unless `NERVIX_PASSPORT_NERVIXPAY_LOOKUP=live`), the offer check, owner and admin routes (`routes/passport.mjs`, every one disabled on the public demo), admin approval that verifies the merchant, revocation on a failed re-check or suspension, `authorizePublish` / `requirePublish` for M4's publish route, `scripts/passport-recheck.mjs`. Business defaults are config (`passport-config.mjs`). Server suite: 888 tests, 0 failures, 0 skipped. Open: client checklist and E2E, admin queue screen, re-check scheduler, closing the house on revoke (M4), NervixPay account control (T27). Details: `docs/architecture/world-platform.md` 7A.

## Current milestone

**Build plan to DONE (superseded 2026-11-30 by the plan of record, [docs/architecture/world-platform.md](docs/architecture/world-platform.md) section 10.0): V2–V5 and B5 remain.** Status on `main` `daa3700`, 2026-11-28:

- **Done:** F0, F1, S1–S4, V1, B1–B4, K1–K3, P1, P3–P5, C3–C9, CT1–CT5 (feature branch `feat/merchant-city-slice`, PR #3). After that: camera recovery (#5), the input clock fix (#8), camera zoom and smooth walking (#9), public demo mode and deploy (#7, #10).
- **Checks:** server 627 tests with 0 failures; app 638/638; `tsc --noEmit` clean. The last browser E2E run had 66 passed and 3 skipped (`docs/evidence/slice/e2e-zoom-green.log`).
- **Visual:** the A01 rubric and camera harness have a baseline of 34.4%. Fidelity round 1 was judged 49.0%. Round 2 is unjudged because its capture was blocked by the disk guard.

Milestones 0 and 1 (Blender pipeline and first district) are complete. The history below records them.

## Done (with evidence)

- Repo created; AGPL-3.0-only; asset policy in `docs/ASSETS.md`.
- Master spec captured: `docs/MASTER_PROMPT.md`. Environment: `docs/ENVIRONMENT.md`.
- `bpy` tooling: `build_m0.py` (scene builder), `validate_scene.py`, `export_glb.py`. (These and the M1 `build_district.py`, `validate_district.py` and `edit_building.py` were retired in Step E; the arrival pipeline replaced them.)
- **Milestone 1 visual pass (executed):** richer district — 142 meshes, two-storey merchant house with balcony, café with awning + 3 outdoor tables, detailed interior (counter, stools, shelves, jars, rug, pendants), casino with 3 arches/piers/steps, fountain (5 parts), 6 trees, 4 lamps, 3 benches, 3 distinct NPCs with hair; **palette sampled from the four reference images inside Blender** (linear RGBA printed); reference planes in a non-exported collection.
  - `validate_district.py` → **12/12 PASS** (142 meshes, 3 buildings, 3 NPCs, 5 fountain parts, 6 actions).
  - Published 9 chunks; app loads canvas, `demo API connected`, presence live.
  - Perf: **~24–26 FPS under SwiftShader software rendering** (was 60 with the sparse scene) — needs a GPU run; optimisation is the next task.
- **Milestone 1 (executed):** `blender --background --python blender/scripts/build_district.py` → `nervix_city_district_01.blend` with plaza + fountain (4 parts), streets, merchant house, café + working interior, casino with arches, 3 NPC variants, ad surface, 3 property slots.
  - `validate_district.py` → **12/12 PASS** (metric, 31 meshes, 3 buildings, 3 slots, ad, interior, 3 NPCs, fountain, 1.800 m NPCs, 2.100 m door, materials, 6 actions).
  - Export: **9 GLB chunks** (district 494,904 B; plaza 87,244; NPCs 366,348; house/cafe/casino/interior/props) + manifest with **12 markers**; copied to `app/public/`; `pnpm build` green.
  - M0 preserved as `blender/scenes/m0_street_corner.blend`.
- **Milestone 0 (executed):** `blender --background --python blender/scripts/build_m0.py` → `nervix_city_district_01.blend` (street corner, kerb, 2.1 m doorway, sign surface, 1.8 m rigged character with `idle`+`walk`).
  - `validate_scene.py` → **7/7 PASS** (metric units, managed collection, 1.800 m character, 2.100 m doorway, materials, actions, collision marker).
  - Export: `nervix_city_district_01.glb` **131,472 bytes**, header `glTF` v2, length matches; manifest with sign marker.
  - Idempotent: rebuild → still 6 objects / 5 meshes / actions `[idle, walk]`, identical GLB size.
  - Runtime: GLB + manifest copied to `app/public/`; blockout is no longer used.
- Backend state machine + provisioning: `server/src/ledger.mjs`, `provision.mjs`.
- Merchant AI employee rules: `server/src/agent.mjs` — approved-knowledge grounding, per-merchant tool authorization, confirmation before checkout/support, player text treated as untrusted data.
- Conversational agent: `server/src/provider.mjs` (offline `localProvider` + replaceable OpenAI-compatible `remoteProvider`) and `server/src/conversation.mjs` (grounded replies, server-side tool execution, cart totals recomputed from the catalog, confirmation gate).
  - API smoke test: "what time do you open?" → "We open at 08:00 and close at 20:00." (1 citation); unknown question → offers support, invents nothing; `open_app` denied; confirmed checkout → order `ord_1` 900 EUR `created`, checkout `awaiting_payment`.
- Paid campaigns: `server/src/campaigns.mjs` — draft→awaiting_payment→scheduled→active, pause/resume, expiry, exclusive-placement conflict detection, servable only when paid and in period.
- Lost Seals quest: `server/src/quests.mjs` (pure) + `/quests/lost-seals`, `/progress`; migration 001 patched with `seals`, seed inserts the quest.
  - Sequential steps, unique seals, no purchase required; progress persists per user.
  - Live: skip → `out_of_order`; step1-3 → advance; seal before step → `seal_locked`; collect → 1 seal; replay → `already_collected`; **step 3 + seal survive restart**.
  - Client: HUD seal counter, **E** collects a nearby seal marker.
- Advertising UI + creative validation: `AdsPanel.tsx`, `GET /placements`, `GET /campaigns`.
  - Creative text ≤120 chars, hex colour, https image; unpaid campaigns never serve.
  - Live: create → `draft`; unpaid `servable False`; request-payment → pay → tick → `servable True cmp_live` with creative.
  - `pnpm build` green; tests **76/76**.
- Admin + moderation: migration `010_moderation`, store admin/audit, `/admin/*` routes.
  - Role checked server-side; every admin action writes `audit_events`.
  - Live: non-admin → `forbidden`; admin lists 4 merchants; suspend mer_1 → `suspended true`; audit shows `('merchant.suspend','mer_1')`.
- Blockers unblocked: **live NervixPay adapter** (`nervixpay.live.mjs`) built from the authoritative repo — payment links, signed `payment.paid` (HMAC-SHA256 over `t.body`, 5-min tolerance), `/api/v1/payments/:id`; **email delivery** (`email.mjs`, Resend when `RESEND_API_KEY` set, else labelled `devCode`); **criterion 16** demonstrated (edit → re-export → DB unchanged).
  - Live adapter tests: valid signature accepted, wrong secret/stale/tampered/malformed rejected (7 tests, total 86/86).
  - Criterion 16: house colour + sign edited in Blender, re-exported (8 assets, 12 markers); merchants 4 / orders 3 / campaigns 3 unchanged.
- Milestone 2 (unblocked parts): agent grounds on the merchant's **real Postgres catalog** (product name/price/fulfilment) with the static list only as fallback; replaceable speech provider + `/agent/:id/speak` with browser text-to-speech fallback; `ACCEPTANCE.md` maps all 17 criteria.
  - Live: cheesecake 600 EUR answered from DB; unknown product → support offer; no provider → `available:false` and client falls back; `pnpm build` green.
- App integration catalog: `apps.mjs`, store connect/list/disconnect, seed 3 apps.
  - Config validated per app; demo connectors always report `demo`; credentials never returned.
  - Live: missing field → `AppError`; connect → `health demo`; only `booking` connected for mer_1; **mer_2 sees none** (tenant isolation); disconnect works.
- Agent knowledge + metering: `usage.mjs`, knowledge routes, migration `009_usage` (+ `monthly_request_cap`).
  - Unapproved knowledge is never used; approved content grounds the answer; cap blocks further inference (`cap_reached`); usage recorded per month.
  - Live: unapproved → "I don't have that information"; approved → "The rooftop is open on Fridays at 19:00."; cap 1 → `cap_reached`; usage row `2026-11 2`.
- Checkout + order history: `CheckoutPanel.tsx`, `GET /orders?buyerId=`, demo pay/fulfil.
  - Fixed id generation (`ord_1` collided with persisted rows) → unique `ord_<time>_<seq>`.
  - Live: order 750 EUR → paid → fulfilled; list empty before, `[(ord_…, fulfilled)]` **after restart**.
- Merchant onboarding: `server/src/merchants.mjs` (validators) + product/agent/appearance routes; migration `008_property_palette`; `MerchantPanel.tsx` in the client.
  - Prices are integer minor units; templates, tones, languages and tools are whitelisted; agent config upserts.
  - Live: float money → `MerchantError`; unknown tool → `MerchantError`; appearance `cafe_shop/#123456` persisted; agent `Sana/warm/en+ro` persisted; `pnpm build` green.
- Admin UI: `AdminPanel.tsx` (suspend/reinstate + audit); `/auth/verify` now returns the real DB role so admins are recognised.
  - Live: admin login → `role admin`, `verified true`; 4 merchants listed; suspend mer_2 persisted; audit shows two `merchant.suspend` actions; `pnpm build` green.
- Refunds: ledger `refund()` (paid/fulfilled → refunded, once), `POST /orders/:id/refund`, Refund button in Orders; migration `011_refunds` allows the state.
  - Live: paid → `refunded` with reason; double refund → `TransitionError`; **persists as `refunded` after restart**; tests **79/79**.
- Performance: manualChunks (three/react) + lazy `SceneView` behind an **Enter the city** gate; `PerfMeter` reports measured FPS in the status pill.
  - Before: one 1188 kB chunk (331 kB gzip). After: shell **17.15 kB (5.63 gzip)**, SceneView 4.65 kB, three 1168 kB loaded only on entry.
  - FPS is measured, not claimed: the 60/30 profiles need the Blender district.
- Account UI: `app/src/ui/AuthPanel.tsx` — email → demo code → verified session; updates HUD and quest.
  - `pnpm build` green after adding `verified?: boolean` to the client Session type.
- Verified email identity: `server/src/auth.mjs` (pure code logic) + `/auth/signup`, `/auth/login`, `/auth/verify`; migration `007_verification` applied.
  - Codes are 6 digits, hashed (SHA-256) at rest, single-use, 10-minute expiry.
  - Live: signup → `devCode`; wrong code → `mismatch`; correct → `verified true`; replay → `already_used`.
- Shared presence: `server/src/presence.mjs` (ws) + `app/src/net/presence.ts`, `RemotePlayers`.
  - `node --test test/` → **64 tests, 64 pass, 0 fail** (auth, presence, quests, ledger, provisioning, campaigns, agent).
  - Live: two clients join → both see each other; move → `x=5 z=-2` broadcast; leave → removed. Public position only.
- Runnable demo API: `server/src/index.mjs` (node:http, in-memory or Postgres, zero deps beyond pg/ws).
  - API smoke test: provision→created, retry→`created:false`; order total 750 EUR; `payment_created`→pending_payment; `payment_succeeded`→paid; replay→paid (no double fulfil); fulfil→fulfilled; unauthorized `open_app` denied; campaign awaiting_payment→scheduled→active→servable `True cmp_now`; unpaid placement `servable False`.
- Demo NervixPay adapter: `server/src/nervixpay.demo.mjs` (`DEMO_MODE = true`, labelled simulated).
- Schema: `server/db/migrations/001_init.sql` plus `002_text_ids`, `003_users_text`, `004_merchants_text` (stable text ids), all **applied** to `nervix_world`.
- Persistence: `server/src/store.mjs` (pg). With `DATABASE_URL` set, orders, properties, users, merchants, **campaigns and conversations** persist.
  - Verified: order → `paid` in DB, read back after restart; campaign `cmp_pg` servable after restart; conversation history 1 → 2 turns after restart.
  - Migrations `005_conversations`, `006_campaigns_text` applied.
- Seed: `server/seed/demo-merchants.mjs` → 3 users, 3 merchants, 3 properties, 3 agents (apostrophe-safe, idempotent).
- Browser runtime: `app/` React 19 + TypeScript + Three.js + R3F.
  - `cd app && pnpm build` → `tsc --noEmit` clean, Vite build **595 modules**, 1176 kB / 328 kB gzip.
  - Third-person controller, camera follow, collision bounds, proximity interaction, HUD, quest shell.
  - Wired to the API: session, property provisioning, catalog, agent chat with confirmation UI; CORS enabled on the server; status pill shows connected/offline.
  - Boots into a labelled **blockout** until the Blender export exists.
- Docs: `SETUP.md`, `BLENDER_GUIDE.md`, `STATUS.md`, `.env.example`.
- Four concept images filed: `docs/references/ref1..ref4`, with mapping, hashes and palette check (`docs/references/README.md`). **Not visually inspected** — no image input in this session.

## Blockers

None external. The 2026-11-27 blockers are resolved: Blender 5.3.0 is installed, Postgres is migrated through 019, and live NervixPay is verified. Two items are decisions rather than blockers:

- an agent model provider for `AGENT_MODEL_BASE_URL` / `AGENT_MODEL_KEY` (the offline `localProvider` answers until then);
- a mobile frame-rate floor (D14: touch works but is outside the DONE gate).

## Next actions

1. **V2 lighting:** Cycles-baked lightmaps and AO, HDRI/sky, ACES, light SSAO and bloom.
2. **Judge fidelity round 2** on A01 once the disk guard allows the capture.
3. **V3 materials:** PBR with bevels, texture atlases, KTX2.
4. **V4 density:** stalls, awnings, bunting and a draw-call budget, plus an E2E frame-time check (no hitch over 100 ms).
5. **B5:** a second street or district (migration 020, chunk load/unload per district, an E2E walk to a new door and back).
6. **V5:** final judged A01 sign-off with the city populated.
7. **Instance the crowd contact-shadow decals.** Crowd draw calls are now measured (`docs/PERF.md`): with 100 bots, 54 per frame on WebGPU (the default) and 96 on WebGL, of which the 30 one-mesh decals are 30 and 60. Instancing them brings the crowd to about 26 (WebGPU) or 40 (WebGL). The whole frame is about 1,480 calls on WebGPU (2,920 on WebGL), which is the larger V4 target.

## Two walk-in houses (done)

Superseded by B2–B4 and P3–P5. Each house's listings now render as product objects in its own room, and owner edits are visible to visitors while cross-owner edits are denied. Both are covered by `app/e2e/products.spec.ts`, `route.spec.ts` and `house-catalogue.spec.ts`, which passed in the last E2E run. The notes below are the original record.

- Authoritative bindings (Postgres): `prop_openplayers` → `usr_openplayers` → **OpenPlayers Studio** → `https://openplayers.live/` (2 listings); `prop_test` → `usr_test` → **Test Builder** → `http://localhost:8790/app` (2 listings).
- Server route `GET /houses/:propertyId` resolves owner, app and listings; rejects `listing_mismatch` / `app_mismatch` (verified by curl).
- Walking verified: plaza → OpenPoker door (9, -8.4) → interior (owner name shown) → exit (9, -5.6); plaza → Test Builder door (6, 4) → interior → exit (6, 6.8).
- **Was open (since resolved, see above):** browser catalogue still showed “Loading…” (page fetch of `/api/houses/...` unresolved); app link therefore not yet rendered. No transaction requests observed (only a Vite `.tsx` source URL, not an API call).
- Blender scene and exports untouched.

## Issue 6 — player input

- Fixed dropped elapsed time on slow renders and coasting after input cancellation. The shared keyboard/pad clock splits at input changes and collision steps; acceleration distance no longer depends on frame partitioning.
- Local socket-only fixture verification: 21 browser cases passed (controls, touch, arrival, route, real wheel/double-click/two-finger zoom); one unchanged conditional skip because the visitor menu has no text field. Keyboard and touch distance ratios also passed four repetitions each. `npm test`: 600 passed. `npm run build`: passed. Local evidence: `docs/evidence/slice/iterations/issue-6/`.

## Conventions

- Metres. Character 1.8 m, doorway 2.1 m, street 6 m, 1 m snap grid.
- Stable IDs: `asset.<kind>.<name>`, `slot.<district>.<n>`, `mat.<name>`, `clip.<name>`.
- Automation touches only `NERVIX_MANAGED`; hand-edited content is never deleted.
- Money is integer minor units; authoritative order state is server-side.
- No secrets or customer records in `.blend` files, exports or git.
- Live checkout now persists the provider link ID against the game order before returning its URL; see SETUP.md.

## Presence startup and favicon repair — 2026-12-02

Work order: repair the public site's presence startup warning and missing favicon.
Lane: client, world-art. Presence already accepted a plaza join and returned live players in Chrome; the warning came from retiring a CONNECTING socket during session startup. Retirement now waits for open before closing, with application handlers detached. Added SVG favicon declaration and conventional ICO fallback.

Regression evidence: `node --test app/src/net/presenceRetirement.test.ts` failed before the fix (1 pass, 1 fail), then targeted presence tests passed 17/17. `npm test` passed 1230/1230, no skips; `npm run build` passed including TypeScript. Existing dependencies reused, no installation. Browser target acceptance recorded in the repair chat after deployment. No server, authentication, payment or Blender changes.
