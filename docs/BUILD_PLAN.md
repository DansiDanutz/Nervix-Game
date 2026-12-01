# Build plan (superseded)

Superseded on 2026-11-30 by the plan of record: [`docs/architecture/world-platform.md`, section 10.0](architecture/world-platform.md#100-plan-of-record). Track and plan work there.

The full prior text is in git history at its last commit, `348f129`:

```
git show 348f129:docs/BUILD_PLAN.md
```

## Where the old ids went

So references like S1, C3 or V2 in commits, PRs and `PROGRESS.md` still resolve. "Done" rows are listed under 10.0 "Done"; open ones are rows of 10.0 "Remaining work"; retired sections say where their content went.

| Old id | Old milestone | New home | State (2026-11-30) |
|---|---|---|---|
| F0 | Server seams | 10.0 Done | done (`5d0170c`) |
| F1 | Client seams | 10.0 Done | done (`348f129`) |
| S1 | Merchant and business authority | 10.0 Done | done (`902a1a6`) |
| S2 | Orders, server pricing, test-only checkout | 10.0 Done | done (`52d7605`) |
| S3 | Private merchant conversations (016) | 10.0 Done | done (`1b908f2`) |
| S4 | Session-bound presence identity (C1 folded in) | 10.0 Done | done (`be34293`) |
| G0, V0 | A01 target square | 10.0 Done | done (`834e105`) |
| V1 | A01 rubric and camera harness | 10.0 Done | done (`1502c4e`) |
| V2 | Fidelity: lighting | 10.0 V2 | partial |
| V3 | Fidelity: materials | 10.0 V3 (KTX2 moves to Q3) | partial |
| V4 | Fidelity: density | 10.0 V4 | partial |
| V5 | Final judged A01 sign-off | 10.0 V5 | open |
| B1 | Plot registry (017) | 10.0 Done | done (`9bc02d8`) |
| B2 | Plot and door contract in the slice | 10.0 Done | done (`db8d28e`, `3312750`) |
| B3 | World directory | 10.0 Done | done (`58f5108`) |
| B4 | Runtime house kit, signboards, interiors | 10.0 Done | done (`376e7f7`) |
| B5 | Second street or district (020) | 10.0 B5 | open (loader merged in PR #37) |
| K1 | Character kit | 10.0 Done | done (`f7e1517`) |
| K2 | House kit | 10.0 Done | done (`c9913ac`) |
| K3 | Product display kit | 10.0 Done | done (`eae3a49`) |
| P1 | Listing display schema (018) | 10.0 Done | done (`9bc02d8`) |
| P3 | ProductDisplays bound to listings | 10.0 Done | done (`376e7f7`) |
| P4 | Owner product editing | 10.0 Done | done (`376e7f7`) |
| P5 | One catalogue per house | 10.0 Done | done (`58f5108`) |
| C3 | Place-scoped presence rooms | 10.0 Done | done (`57a5591`) |
| C4 | Presence transport hardening | 10.0 Done | done (`57a5591`) |
| C5 | Appearance data | 10.0 Done; successor M2 | done (`58f5108`) |
| C6 | Crowd rendering | 10.0 Done | done (`079dc82`) |
| C7 | Skinned avatar runtime | 10.0 Done | done (`079dc82`, `8e1c0c1`) |
| C8 | Fixture walkers and merchant NPCs | 10.0 Done | done (`079dc82`) |
| C9 | Presence privacy (019) | 10.0 Done | done (`98b01cd`) |
| CT1 | Control coverage and key fixes | 10.0 Done | done (`b9103d9`) |
| CT2 | Talk to the merchant | 10.0 Done | done (`fe69491`) |
| CT3 | Player chat | 10.0 Done | done (`57a5591`) |
| CT4 | Touch controls | 10.0 Done | done (`d72032e`) |
| CT5 | Accessibility and control settings | 10.0 Done | done (`d72032e`) |
| CT6 | Camera zoom (outside the old plan) | 10.0 Done | done (PR #9) |
| D1-D15 | Decisions and defaults | 10.0 "Defaults from the old build plan" | see there |
| Conventions | Slice token, kit owner, district check, shell token, migrations, E2E, proof | 10.0 "Conventions still in force" | see there |
| F1 handoff notes | `placeId()` vs `placeKey()`, playerState hookup, E2E ports, F1 gate | 10.0 "Conventions still in force" (place ids, E2E); F1 gate in 10.0 Done | place-id rule in force; F1 pixel-diff gate never recorded |
| §(a) | Current state per area | retired; see [`STATUS.md`](../STATUS.md) | retired |
| What DONE means per area | Area groupings of ids | retired; DONE = 10.0 "Remaining work" empty | retired |
| §(c) | Waves W0-W5 and serial chains | retired; lanes in [`docs/operating-model.md`](operating-model.md) and the slice token in 10.0 Conventions | retired |
| §(c) | At most two or three workflows at once | 10.0 "Conventions still in force" (Concurrency) | in force |

P2, C1 and C2 were never defined as milestones; C1 was folded into S4. Migration numbers live only in [`server/db/migrations/README.md`](../server/db/migrations/README.md).
