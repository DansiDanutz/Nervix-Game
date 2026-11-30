# District build (phase B)

One command rebuilds the runtime slice from committed sources:

```sh
node scripts/build-district.mjs nervix_city_district_01            # build, reuse the committed lightmap atlas
node scripts/build-district.mjs nervix_city_district_01 --rebake   # full Cycles bake in 8 parts (about an hour)
node scripts/build-district.mjs nervix_city_district_01 --check    # rebuild, compare with the committed stamp, restore the tree
```

Blender is `$BLENDER` or `blender` on `PATH`. The build refuses any Blender other than
`REQUIRED_BLENDER` (5.3.0) in `scripts/build-stamp.mjs`, and CI rejects a stamp from another version.
Every step runs with `--python-exit-code 1`, because Blender otherwise exits 0 when a script raises.
Blender's temporary files go to `$TMPDIR`, so point it at a disk with room.

`--check` needs `app/public/slice`, `blender/textures` and `blender/assets` clean in git, untracked
files included. It hashes the inputs, rebuilds, compares the whole fresh stamp with the committed one,
then restores those directories from git. It cannot be combined with `--rebake`. An input that differs
before the build means the sources changed since the stamp (rebuild and commit). An input that the
build itself rewrote differently, such as a procedural texture, counts as not reproducible.

Exit codes, for both modes:

| Code | Meaning |
|------|---------|
| 0 | reproducible (`--check`), or built |
| 1 | not reproducible, or inputs changed since the stamp |
| 2 | wrong Blender: the local one, or the one the committed stamp was built with |
| 3 | could not run: usage error, a failed Blender step, a dirty tree, a git error |

## What it does

1. Copies `blender/scenes/nervix_city_district_01.blend` over `blender/scenes/nervix_city_slice_01.blend`.
   The slice .blend is an intermediate. It is git-ignored and recreated on every build, so no build starts
   from a half-edited scene. The district .blend is never written.
2. Runs `BUILD_STEPS` from `scripts/build-stamp.mjs`, in order, and stops at the first failure:
   `build_openpoker_slice.py`, `build_arrival_slice.py`, `arrival_bake.py` (`--reuse` by default),
   `export_openpoker_slice.py`, `export_arrival_slice.py`.
3. Writes `app/public/slice/build-stamp.json`, which records the sha256 of every input and every output.
   Inputs are hashed after the build, so the stamp matches the tree you commit (the build regenerates
   the procedural textures in `blender/textures`, which are inputs too).
   It has no timestamps, so two identical builds write byte-identical stamps.

## Inputs and outputs

Inputs (computed by `stampInputs` in `scripts/build-stamp.mjs`):

- the district spec, `shared/contracts/districts/<id>.json`;
- `shared/contracts/house-plots.json`, the district .blend and `app/public/kits/k1/k1_pedestrian.glb`;
- every module under `blender/scripts/` that the entry scripts import, followed transitively;
- every non-dot file under `blender/textures/arrival`, `blender/textures/openpoker` and `blender/assets/fountain`.

A missing input is an error. It never yields a silently smaller stamp.

Outputs: `app/public/slice/manifest.json` and the three slice GLBs.
`exports/slice/` holds the intermediates, including the raw float lightmap `ar_lightmap_raw.exr`. It is
git-ignored and never stamped.

## How CI uses the stamp

CI has no Blender. `node scripts/check-world.mjs` reads the committed stamp and fails with:

- `build-stamp.missing` when there is no stamp;
- `build-stamp.invalid` when the file has the wrong contract or version, the wrong output list, or
  was built with another Blender;
- `build-stamp.stale` when an input was added, removed or changed since the build. The fix is to rebuild;
- `build-stamp.output` when a committed output differs from what the build wrote, which means it was
  edited by hand. The fix is to rebuild, never to edit the stamp.

`--stamp none` skips the check. Only the fixture tests use it.

## Determinism

The build is reproducible, and three things make it so:

- `mesh_canon.py` sorts faces (`bm.faces.sort`) into a canonical order before export, so bmesh
  operations that iterate in hash order cannot reorder the GLB;
- generated names and materials come from stable keys. For example, `arrival_people.people_material_name`
  gives one shared material per colour, which also keeps the material count within the 140 budget;
- the lightmap step reuses the committed atlas unless `--rebake` is given. The bake records a
  fingerprint of the LightmapUV layout (`uv_sha256` in `ar_lightmap.json`); `--reuse` stops when the
  rebuilt slice's object set or UV layout differs, or when `ar_lightmap.jpg` is not the image the
  meta's `image_sha256` records. The atlas and the meta are each written to a temporary file and
  renamed into place, so neither is ever half-written. An interruption between the two renames can
  leave a new atlas next to the old meta; `image_sha256` catches that pair on the next `--reuse`. It stops on a layout change because the old atlas would land on new UVs
  (the first frame went about 7 luma points darker when it did).

`blender/tests/test_build_determinism.py` and `test_arrival_bake_reuse.py` cover these. The end-to-end
check is: build, commit, then run `--check`. It must print `build-district: reproducible`.

## Rebake

`--rebake` runs `arrival_bake.py` as 8 Blender processes (`--part i --parts 8`, 2048 px, 48 samples).
Each part bakes every 8th object into a shared float atlas, and only the last part encodes it. A single
long bake process gets stopped after about 15 minutes on the Studio, which is why the bake is split.
Rebake only when lighting, geometry that receives the bake, or bake settings change.

## Where to run it

The Studio's disk guard (`workflow_guard.py`, 25 GiB reserve) holds Blender while free space is below the
reserve. Never bypass it. When it holds, build on the Mac mini (see `~/.config/agent-context/duo.md`):
clone the branch there, run the build, and commit and push from the mini. Nothing has to come back to
the Studio except through `git pull`.

## Adding a district

`BUILDABLE` in `scripts/build-district.mjs` lists the districts this pipeline builds. A new district needs
its own spec, its own blend pair, and an entry there. Phase D makes the loader generic; until then the
pipeline builds `nervix_city_district_01` only.
