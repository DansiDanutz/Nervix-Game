# District spec (A1, A2)

`shared/contracts/districts/nervix_city_district_01.json` is the single source of truth for the
arrival district (Fountain Square). It answers audit finding H1 (no spec), M6 (three district
names) and M7 (`schema_version` never read). CI now checks the world (H6). Phase A does not move
any value out of the scripts: every hardcoded copy stays where it is and a drift test binds it to
the spec. Phase C switches the producers and consumers to read the spec.

## Canonical id and aliases

The canonical id is `nervix_city_district_01`, the manifest `district` and the OpenPoker
exporter's `DISTRICT`. Three other names are aliases, each with one scope. They are not
different districts, and none of them is accepted where the canonical id is required:
check-world fails a manifest whose `district` is an alias (or any other name than `id`).

| Alias | Scope | Where it is used |
|---|---|---|
| `central-plaza` | presence | `app/src/App.tsx:151` `usePresence({district})`; `server/seed/demo-merchants.mjs:25` districts row |
| `merchant-quarter` | plots | `plot_district`: `arrival_plots.py:26`, `017_plots.sql:13`, `025_merchant_onboarding.sql:39`, `demo-merchants.mjs:26` districts row, manifest `runtime_layout.plots[].district` |
| `nervix_arrival_square` | asset | the arrival GLB asset id, `export_arrival_slice.py:337`; equals `budgets.glb.asset_id` |

`place_id` is `plaza`, the server `DEFAULT_PLACE` and the app `DEFAULT_PRESENCE_PLACE`.

The validator requires exactly one alias per scope. The plots alias must equal `plot_district`
and the asset alias must equal `budgets.glb.asset_id`. District ids and alias ids share one
namespace, and plot ids have their own: check-world validates every `*.json` spec in
`shared/contracts/districts/` (except the schema and `known-drift.json`) and fails a district,
alias or plot id that two specs both claim.

## Fields, units and frames

Values are in metres. Blender is Z-up (x east, y north toward OpenPoker). Runtime is three.js
Y-up, with `runtime = (bx, bz, -by)`. A plan direction (x, y) becomes `[x, -y]`. Yaw is in
radians: `atan2(out_x, out_z)` of the runtime outward vector. Runtime points have 3 decimals;
directions and yaws have 6 (`coordinates.precision`). The `coordinates` strings are `const` in
the schema, so a spec cannot redefine the frames.

There is one rounding rule. The spec stores the exact conversion rounded to its precision, by
any rounding mode. The checks never round: they compare the stored value against the unrounded
conversion within half a unit of the last decimal (`0.5 * 10^-d`, plus 1e-9 of float slack).
Python `round` (half to even), `toFixed` and `Math.round` split binary ties such as `-37.8125`
differently, and all of them pass. Values that are not rounded (bounds, manifest copies of the
spec runtime values) compare within 1e-6.

| Field | Meaning |
|---|---|
| `contract`, `version`, `frozen` | Always `"district"`, `1`, `true` |
| `aliases[] {id, scope, where}` | One alias per scope (`presence`, `plots`, `asset`) |
| `bounds.blender {x0,x1,y0,y1}` / `.runtime {minX,maxX,minZ,maxZ}` | Walkable plaza box. `minZ = -y1`, `maxZ = -y0` |
| `spawn {marker, blender, runtime, yaw}` | The `arrival_spawn` empty and the facing |
| `plots[]` | The B2 street plots: id, marker, facade, `size_class`, door and outward in both frames, yaw |
| `doors[]` | The test builder door: marker, slot, `place_id`, `plot_id`, Blender position and outward, runtime `{x,z,yaw}` |
| `venues[]` | OpenPoker (alias `casino`): its chunk and its door threshold in both frames, with yaw |
| `chunks.required` / `.collections` | The chunks the arrival GLB replaces; Blender collection to chunk |
| `budgets.glb` | Exclusive limits (`*_below`): bytes, triangles, meshes, materials, primitives |

`district.schema.json` (draft 2020-12) closes every object (`additionalProperties: false`).
`district-spec.mjs` validates it with no dependencies, and throws on any keyword it does not
implement. `specConsistency` checks the rules a schema cannot express:

- runtime values equal the converted Blender values
- ids are unique
- the door's plot exists
- chunks are collections
- the plots alias is exactly `plot_district`, the asset alias is `budgets.glb.asset_id`, and
  each scope has exactly one alias

The validator also throws on a keyword beside `$ref` other than an annotation, and compares
`const`, `enum` and `uniqueItems` by value with sorted keys, so key order never matters.

## Where each value lives and the test that binds it

Each drift test is named by its file: py is `blender/tests/test_district_spec.py`, app is
`app/src/scene/districtSpec.test.ts`, srv is `server/test/district-spec.test.mjs`, and cw is
`scripts/check-world.mjs`, tested by `scripts/check-world.test.mjs`.

| Spec value | Hardcoded at | Bound by |
|---|---|---|
| `bounds.blender` | `export_arrival_slice.py:50` `BOUNDS_BLENDER` | py `test_bounds` |
| `bounds.runtime` | `slice.ts` parse of manifest `plaza.bounds` | app plaza test, cw `manifest.plaza.bounds` |
| `spawn.blender` | `build_arrival_slice.py:112` | py `test_spawn_marker` |
| `spawn.yaw` | `export_arrival_slice.py:49` `SPAWN_YAW` | py `test_spawn_yaw` |
| `spawn.runtime` + yaw | `slice.ts:111` `STREET_SPAWN`; manifest `plaza.spawn` | app `STREET_SPAWN`, cw `manifest.plaza.spawn` |
| `plots[]` (Blender) | `arrival_plots.py:74` `PLOT_SPECS` (with `arrival_frontage.py:14-23`) | py `PlotSpecDriftTest` |
| `plots[]` (runtime) | `arrival_plots.plot_record`; manifest `runtime_layout.plots` | py, app plots test, cw `manifest.plots.*` |
| `plots[].id` | `house-plots.json`; `025_merchant_onboarding.sql:39-42` | py contract order, srv 025 test |
| `plot_district` | `arrival_plots.py:26`, `017_plots.sql:13`, `025...sql:39` | py, srv 017/025 tests, app plots test |
| `doors[test_builder_door]` | `build_arrival_slice.py:104-109` (`arrival_frontage.py:15-16`) | py `test_test_builder_door_marker` |
| door runtime | manifest `plaza.test_builder_door`; `slice.ts:86` `propertyId` | app door test, cw `manifest.plaza.test_builder_door` |
| `venues[openpoker].threshold_blender` | `openpoker_common.py:37` + `openpoker_facade.py:22` (`:14` sill); `arrival_casino.py:18` | py `VenueDriftTest` |
| venue runtime + yaw | `export_openpoker_slice.py:171`; manifest `facade_door` | app facadeDoor, cw `manifest.facade_door` |
| `id` | `export_openpoker_slice.py:33` `DISTRICT`; manifest `district` | py, cw `manifest.district` (exact id, no alias) |
| presence alias | `App.tsx:151`, `demo-merchants.mjs:25` | app App.tsx test, srv seed test |
| `plot_district` seed row | `demo-merchants.mjs:26` | srv seed test (parses every VALUES tuple) |
| `place_id`, door/venue `place_id` | `place-ids.json`, `place.ts:13`, `presence-places.mjs:16-18` | py, app, srv place-id tests |
| `place_id`, door/venue `place_id` (presence) | `presencePlace.ts:13` `DEFAULT_PRESENCE_PLACE`, `:16` `PLACE_ID` | app presencePlace test (through `presencePlaceId`) |
| `spawn.runtime` + yaw (camera) | `build_arrival_slice.py:36-37` `CAM_EYE`, `CAM_TARGET` | app test: `cameraRig.thirdPersonFrame` at the spawn with `VIEW.exterior`, within 0.005 |
| `chunks.required`, `.collections` | `export_arrival_slice.py:53-58`; manifest `replaces_chunks` | py `test_chunks`, app, cw |
| `budgets.glb` file, bytes, triangles | `export_arrival_slice.py:46-48`, asset id `:337` | py `test_glb_budget`, cw `glb.*` |
| meshes, materials, primitives budgets | spec only (no exporter assert yet) | cw `glb.meshes/materials/primitives` |
| `bounds.runtime` within the server clamp | `presence-places.mjs:32` (looser on purpose) | srv containment test |

check-world also checks every manifest asset against the file on disk: bytes, sha256 when the
manifest records one, and triangles. It also requires `schema_version` 1. An asset file name must
be a single path segment that does not start with a dot, must be a regular file and must be
at most 64 MiB, or the check fails before reading it (`asset.path`, `asset.file`, `asset.size`).

For a GLB in the district frame (no `placement_runtime` offset), check-world also checks the
marker nodes it contains against the spec: `arrival_spawn` against `spawn.runtime`, the door
marker against the converted door position, the venue marker against `threshold_runtime`, and
plot markers against `door_runtime`, within 1e-3 (`glb.marker`). A marker under a rotated or
scaled parent fails. A marker the GLB does not contain is not checked: the arrival GLB at
a802cf0 carries none of the spawn, door or plot markers, and the facade carries the threshold
marker. Triangles and primitives are rendered totals: each default-scene node that draws a mesh
counts it once (times its EXT_mesh_gpu_instancing count), so linked duplicates and instances
cannot slip under the budgets; meshes and materials count definitions. The GLB at a802cf0
measures 14864852 bytes, 181913 triangles, 516 meshes, 109 materials and 902 primitives, all
under budget. The OpenPoker facade measures 250068 bytes (31 primitives); the salon 1498484
bytes (35 primitives).

## Versioning rule

v1 is frozen. A change can add an optional field, a plot, a door or a venue. It must never
rename or reuse a field, a plot id, a door id or an alias. A breaking change needs a new
`version` with its own schema. Moving a value means changing the spec, the hardcoded copy and
(until phase C) the binary in one PR. The drift tests and check-world fail until all three agree.

## known-drift.json (ratchet)

`shared/contracts/districts/known-drift.json` is optional:
`{contract: "known-drift", version: 1, entries: [{check, subject?, observed, expected, finding}]}`.
`subject` is the asset file for `asset.*`, `glb.*` and marker checks, and null otherwise. An entry
matches an issue only when `check`, `subject`, `observed` and `expected` all match, so an entry
for one GLB never excuses the same check on another file.

- A listed mismatch that still reproduces with the same values is a warning.
- A listed mismatch that no longer reproduces fails as `known-drift.fixed`.
- A changed `observed` value fails twice: as the mismatch, and as `known-drift.fixed`.
- An entry missing a required field fails as `known-drift.schema`, and then excuses nothing.

The list can only shrink. On a pull request, CI fetches the base commit's `known-drift.json` (an
absent file is an empty list) and runs `check-world --known-drift-base <file>`, which fails each
entry the base does not list as `known-drift.added`. On main at cb67c84 the manifest, GLBs and
spec agree, so no known-drift file exists.

## What phase C switches

- The Blender builders and exporters read bounds, spawn, plots, the door, the OpenPoker
  threshold, chunks and budgets from the spec, replacing the constants in the table.
- The exporters write the spec id and the spec version into the manifest, plus sha256 per asset.
- The app takes the fallback spawn, bounds and door from the spec, and its presence district from
  the presence alias.
- The server migrations and seed are generated from, or checked against, the spec. The presence
  clamp derives from `bounds.runtime` plus a margin.
- The drift tests then shrink to "the reader reads the spec". check-world stays.

## Hardcoded sites left unbound, and why

- `slice.ts:86-89` `TEST_BUILDER_DOOR.position [6, 0, 4]`: the legacy fallback for a manifest
  without a plaza door. It is not the arrival door; the door from the manifest is bound.
- `017_plots.sql:28` `slot-01..08`: legacy non-street plots, not part of the arrival district.
- `presence-places.mjs:32` plaza box (-42, 40, -40, 40): deliberately looser. Only containment
  is bound.
- `arrival_camera.py:48` `casino_front_doors (0, 9.7, 2.4)`: a camera look target. Its y is the
  threshold plane, already bound via `arrival_casino.FRONT_Y1`.
- `arrival_frontage.HOUSE_X`, `SHOP_PLANE`: geometry. They are bound only through the door and
  plot positions they produce.
- Manifest `facade.door_threshold` / `facing`: duplicates of `runtime_layout.facade_door`. Only the
  runtime layout is read by the app and checked.
- Test literals: `plazaWalkers.test.ts:7`, `skyDome.test.ts:8`, `app/e2e/*.spec.ts`, the server
  test and seed fixtures (`seed/fixtures/*.mjs`) using `merchant-quarter` and `central-plaza`.
  These are test data, not producers.
- Kit pipelines that name the district `.blend`: `k1_common.py` (pins its path and sha256 for the
  K1 pedestrian kit), `k2_*` and `k3_*` (their own kit `.blend` files) and the hand-run
  `validate_openpoker_slice.py`. These are file names, not spec values.
- The pre-arrival builders (`build_district.py`, `build_m0.py`, `export_glb.py`,
  `edit_building.py`, `validate_scene.py`, `validate_district.py`) were retired in step E. Nothing
  imported or ran them, and three of them (`build_district`, `build_m0`, `edit_building`) overwrote the district `.blend` outside the build.
  `blender/tests/test_no_legacy_builders.py` keeps them out.
- Manifest assets record no sha256 yet. The sha256 check is ready but dormant until phase C,
  when the exporters write it. A stale GLB with the same byte count is caught only by its
  triangle count and its marker nodes until then.

## Loading a district by id (phase D)

- **Registry**: `shared/contracts/districts/district-registry.mjs` loads every spec in the
  spec directory (not `__fixtures__/`). It drops a spec that fails its own checks, that has a
  `version` other than 1, whose file name is not `<id>.json`, or that clashes with another spec.
  `byPresenceName(name)` accepts a presence alias or a canonical id. The default is
  `nervix_city_district_01`.
- **Server**: a presence `join` may name a `district` (a presence alias or a canonical id). If
  it is absent, the player joins the default district; if it is unknown, the server sends the
  `"unknown district"` error and the socket may retry. Rooms are keyed `<districtId>:<place>`,
  the district is fixed for the socket, and frames carry only the bare place. The welcome adds
  the presence alias as `district`.
- **App**: `?district=<id>` picks a row of `app/src/scene/districts.ts`, which holds the
  presence alias, the asset folder and the spawn. A malformed or unknown id falls back to the
  default and shows a notice. The slice manifest must have `schema_version` 1 and its
  `district` must match the requested one.
- **Adding a district**: add the spec file plus one row in `districts.ts`. A test fails if the
  table and the spec directory disagree. The loader, the resolver and the server need no change.
- **Exit check** (a second district with no code change): the `test_annex` fixture loads through
  the registry (`district-registry.test.mjs`), its rooms are kept apart from the default's
  (`server/test/presence-districts.test.mjs`), and the app resolves it from an injected table
  (`districts.test.ts`). A full in-browser render needs its own GLB and manifest, so it waits
  for the per-district export in PR #36.
- **Follow-ups**:
  - The OpenPoker salon and facade assets, and the devCamera A01 pose, are shown only in the
    default district.
  - In other districts, the chunks hidden for the facade stay hidden and the venue door can
    still be entered.
  - Resolved by E1 (PR #43): CityScene and the global `/manifest.json` fallback are retired. A
    district without `runtime_layout.plaza` shows an `arrival-missing` error alert over a dark room.
  - The deed wizard's plot list is not filtered by district.
