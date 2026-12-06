# Nervix World

**A persistent 3D city where players meet real merchants, talk to their AI employees, and buy through NervixPay.**

Nervix World is a Blender-first 3D adventure game and merchant platform. The city is the interface: you walk in as a customizable character, enter a merchant's property, talk to that merchant's AI employee, use a connected app, and complete a confirmed purchase.

- **Visual source of truth:** Blender (`.blend` projects are mandatory deliverables)
- **Runtime:** browser game, React + TypeScript + Three.js + React Three Fiber
- **Backend:** identity, merchant provisioning, agent tools, orders, payments, campaigns
- **Payments:** NervixPay (server-side adapter, demo adapter until live credentials exist)

## Licence

**AGPL-3.0-only** for all code (`LICENSE`). Assets are licensed separately — see [docs/ASSETS.md](docs/ASSETS.md).

## Status

Playable merchant city slice. You arrive on Fountain Square, walk the district, enter the OpenPlayers Casino salon and two owner-bound merchant houses (OpenPlayers Studio, Test Builder), talk to each house's AI employee, browse its products and chat with other players. Payments run through NervixPay: a demo adapter by default, and the live adapter when credentials are set.

- **Public demo:** https://world.nervixpay.live has payments and paid providers switched off. See [DEPLOY.md](DEPLOY.md).
- **Checks on `main` (2026-11-28):** server 627 tests with 0 failures, app 638/638, `tsc --noEmit` clean. The last browser E2E run had 66 passed and 3 skipped.
- **Still open:** visual fidelity V2–V5 (the A01 arrival is judged 49.0% against its reference) and B5, a second district.

[STATUS.md](STATUS.md) lists each capability with its evidence. [PROGRESS.md](PROGRESS.md) carries the working log and next steps.

## The Market Corner: free market notes, open to everyone

At the east end of the arrival street, a big screen shows free market notes written by SemeOS: the latest trading tips, the Fear & Greed reading, and BTC, ETH and SOL. Sit on one of the stools and press `E` to read the notes in full. Guests need no account: the landing page's **Market Corner** link opens the same notes. The server checks for new tips every 30 minutes and refreshes the market numbers every 4 hours, and SemeOS writes new tips every 12 hours. These are free notes for learning, not financial advice.

**The corner is a first draft. If Nervix World reaches 1000 stars on GitHub, we will build it a proper room.** If you like it, [star the repository](https://github.com/DansiDanutz/Nervix-Game).

## Layout

| Path | Contents |
|---|---|
| `blender/scenes/` | Editable district assembly files (`nervix_city_district_01.blend`) |
| `blender/assets/buildings/` | Merchant house, café, casino venue, interiors, modular architecture |
| `blender/assets/characters/` | Player base, merchant NPC variants, rigs, clothing, actions |
| `blender/assets/props/` | Fountain, trees, signs, banners, interaction objects |
| `blender/materials/` | Shared editable materials |
| `blender/textures/` | Editable texture sources and export textures |
| `blender/scripts/` | `bpy` tooling: build, validate, export, manifest |
| `exports/` | Generated runtime assets and the versioned scene manifest |
| `app/` | Browser client: React 19, TypeScript, Three.js and React Three Fiber, with Playwright E2E in `app/e2e/` |
| `server/` | API, presence WebSocket, Postgres migrations (`server/db/migrations/`) and seeds |
| `shared/` | Versioned contracts shared by client and server in `shared/contracts/` (place ids, house plots, avatar presets, product categories) |
| `scripts/deploy/` | Public demo install, launchd services and rollback |
| `docs/` | Master prompt, plan of record (`docs/architecture/world-platform.md`), controls, performance, art direction and evidence |

## Requirements

- Blender 5.x (5.3.0 verified) for the `.blend` sources and exports
- Node.js 20+ and pnpm
- Postgres 16 (presence uses the server's own WebSocket)

## Getting started

```sh
# backend: create and migrate the database, seed it, start the API
createdb -h /tmp nervix_world
for f in server/db/migrations/*.sql; do psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1 -f "$f"; done
node server/seed/demo-merchants.mjs | psql -h /tmp -d nervix_world -v ON_ERROR_STOP=1
DATABASE_URL="postgresql:///nervix_world?host=/tmp" PORT=8787 node server/src/index.mjs

# client
cd app && pnpm install && pnpm dev

# checks
(cd server && pnpm test) && (cd app && pnpm test && pnpm build)
```

[SETUP.md](SETUP.md) covers environment variables and live NervixPay. [BLENDER_GUIDE.md](BLENDER_GUIDE.md) covers the Blender workflow, [docs/CONTROLS.md](docs/CONTROLS.md) the controls and [docs/PERF.md](docs/PERF.md) performance. The full specification is in [docs/MASTER_PROMPT.md](docs/MASTER_PROMPT.md).


## Build the merchant city

[Game brief](game.md) · [Roadmap](Roadmap.md) · [Architecture](ARCHITECTURE.md) · [Original image gallery](assets/references/README.md) · [Contributing from any harness](CONTRIBUTING.md)
