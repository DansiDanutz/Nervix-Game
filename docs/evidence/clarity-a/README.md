# Clarity phase A: A0 gate, A1 anisotropy, A2 exposure

Branch `feat/clarity-a` from `origin/main` `daf4c45`. The items come from the clarity plan, items A0 to A2. The frames are the first untouched frame from `app/e2e/first-frame-quality.spec.ts` at 1672x941, DPR 1, `PW_GL=metal`, on WebGPU Ultra and WebGL High.

- `compare.png`: before | after for WebGPU (top) and WebGL (bottom), at 0.3 scale.
- `groundfar-webgpu-1to1.png`: the gate's `groundFar` region (x 560-1100, y 520-640) at 1:1 on WebGPU, before | after. This is where the anisotropy shows.
- `groundfar-attribution.png`: the same region at 1:1 on both backends for main, A2 only (anisotropy 1, exposure 1.6), A1 only (anisotropy 16, exposure 1.2311) and A1 + A2. The cobbles resolve only in the two A1 panels.

## What changed

| Item | Change | Files |
|---|---|---|
| A0 | Clarity gate beside A01. Per-region Laplacian variance and Tenengrad floors, plus a whole-frame mean-luma band for each backend. A 1 px box-blurred copy of the frame must fail the gate (negative control). The A01 baselines are unchanged. | `app/src/quality/clarityMetrics.ts` (+ test), `app/e2e/first-frame-quality.spec.ts`, `app/e2e/baselines/first-frame.json` (new `clarity` key) |
| A1 | Anisotropy 16, clamped to the renderer maximum (WebGL `capabilities.getMaxAnisotropy()`, WebGPU `getMaxAnisotropy()` = 16). It applies to every image slot (map, normal, roughness, metalness, lightMap, ao, emissive, alpha, ...) of the arrival GLB, the OpenPoker salon and facade (both through `useLitClone`), the K2 houses, the K3 product kit and the district GLB chunks (`CityScene`). PlazaDressing and MerchantHouse used a hard-coded 4 and now use the shared value. A DEV probe (`window.__nervixArrival.anisotropy`) reports the live sampler state of the drawn arrival textures, and the first-frame E2E asserts it. | `app/src/render/textureAnisotropy.ts` (+ test), `app/src/render/useTextureAnisotropy.ts`, `metalReflection.ts`, `MerchantHouse.tsx`, `ProductDisplays.tsx`, `PlazaDressing.tsx`, `CityScene.tsx`, `ArrivalSquare.tsx` (probe) |
| A2 | `lighting.view.exposure` goes from 1.2311 to 1.6 (x1.30, +0.378 EV). The lift lives in `blender/scripts/arrival_view.py` (`GAME_EXPOSURE_LIFT` = 0.37807, 4-digit rounding as before), so a re-export keeps it; `blender/tests/test_arrival_view.py` checks that the manifest equals the grade plus the lift. | `app/public/slice/manifest.json`, `blender/scripts/arrival_view.py` (+ test), `blender/scripts/export_arrival_slice.py` |

**Not covered by A1** (texture paths without the shared anisotropy): the K1 pedestrian kit (`Pedestrians.tsx`) and the avatar (`SkinnedAvatar.tsx`), both off limits for this branch; `SetDressing`'s striped canvas texture, which draws only without the arrival layout; `ContactShadow`'s render target and the label `CanvasTexture`s, which are screen-facing or blurred by design. The `SceneView.tsx` comment that `lighting.view` "matches the view the Blender bake was graded under" is now out of date (the view adds the game lift); `SceneView.tsx` is off limits for this branch, so the comment is left for the renderer lane.

None of these files are post, renderer, sky, quality-tier or avatar files.

## First frame: before (origin/main) vs after (A1 + A2)

"Before" is the median of 6 WebGPU and 5 WebGL runs of `daf4c45`, from two suite runs. "After" is the median of 3 runs per backend, from the final gated suite run. Sharpness is measured at full resolution.

| Metric | WebGPU before | WebGPU after | Δ | WebGL before | WebGL after | Δ |
|---|---|---|---|---|---|---|
| **A01 score** (floor) | 0.2337 | **0.2437** | +4.3% | 0.2369 | **0.2479** | +4.6% |
| A01 floor (baseline − 0.004) | 0.2298 | 0.2298 | | 0.2331 | 0.2331 | |
| SSIM | 0.0603 | 0.0593 | −1.6% | 0.0621 | 0.0615 | −1.0% |
| histogram distance | 0.5929 | 0.5719 | −3.5% | 0.5883 | 0.5656 | −3.9% |
| median fps (3 s) | 59.9 | 59.9 | 0 | 59.9 | 59.9 | 0 |
| mean luma | 81.4 | 91.7 | +12.6% | 85.5 | 96.1 | +12.4% |
| whole lapVar / Tenengrad | 836 / 11656 | 1092 / 14405 | +31% / +24% | 861 / 11289 | 1167 / 14075 | +35% / +25% |
| hillFar | 750 / 12513 | 898 / 14674 | +20% / +17% | 848 / 12835 | 1014 / 15002 | +20% / +17% |
| buildings | 503 / 8772 | 548 / 9446 | +9% / +8% | 476 / 7740 | 514 / 8181 | +8% / +6% |
| groundFar | 1452 / 25332 | 2470 / 32405 | **+70%** / +28% | 1374 / 23514 | 2684 / 31889 | **+95%** / +36% |
| groundNear | 423 / 11899 | 671 / 16556 | +59% / +39% | 508 / 12092 | 817 / 16993 | +61% / +41% |

**Separating A1 from A2.** Laplacian variance and Tenengrad scale with contrast squared, so the 12.6% luma lift alone raises them. Two extra 3-run suites isolated each change, and `contrastNormalized()` (sharpness divided by the region's luma variance) removes the brightness term. Medians, lapVar / Tenengrad normalised by luma variance:

| Region | backend | main | A2 only (aniso 1, exp 1.6) | A1 only (aniso 16, exp 1.2311) | A1 + A2 |
|---|---|---|---|---|---|
| groundFar | WebGPU | 0.545 / 9.48 | 0.570 / 9.92 (+5%) | 0.893 / 11.60 (**+64%**) | 0.873 / 11.51 (+60%) |
| groundFar | WebGL | 0.548 / 9.37 | 0.578 / 9.63 (+5%) | 1.009 / 11.81 (**+84%**) | 1.003 / 11.90 (+83%) |
| groundNear | WebGPU | 0.178 / 5.01 | 0.186 / 5.14 (+5%) | 0.240 / 6.02 (**+35%**) | 0.252 / 6.23 (+42%) |
| groundNear | WebGL | 0.214 / 5.09 | 0.228 / 5.24 (+6%) | 0.289 / 6.19 (**+35%**) | 0.308 / 6.41 (+44%) |
| whole | WebGPU | 0.319 / 4.44 | 0.316 / 4.44 (−1%) | 0.384 / 5.03 (+20%) | 0.383 / 5.05 (+20%) |
| whole | WebGL | 0.335 / 4.39 | 0.338 / 4.41 (+1%) | 0.415 / 5.03 (+24%) | 0.420 / 5.07 (+25%) |
| hillFar, buildings | both | | within ±2% | within ±2% | within ±3% |

So the detail gain on the paving comes from A1. A2 is a brightness change: it adds about 5% normalised sharpness on the ground and nothing on the hill and facades, whose raw +8-20% is the luma lift. A01 does not see A1 at all: A2 alone scores 0.2442 / 0.2489 and A1 + A2 scores 0.2437 / 0.2482 (A01's SSIM term rewards haze, as the gate's header says). A1 alone scores 0.2344 / 0.2376.

**A1 at runtime.** The probe read the live textures of the drawn arrival GLB in every run: 37 image textures on WebGPU and 51 on WebGL, all at anisotropy 16, with renderer maximum 16 on both. In the A2-only suite every one read 1 (expected 1), and the paving crop shows the difference on both backends. That covers WebGPU too, not only the fake renderers in the unit test.

The fps is the median rAF rate over 3 s. In this headless harness it is capped at the display cadence (60), so it shows that the 60 fps floor holds before and after, not how much headroom is left. The plan's uncapped audit measured A1 at 0 fps within noise.

The run-to-run spread is under 3% on every region and under 0.0005 on A01.

## A2: how 1.6 was chosen

Each row is a single suite run with A1, `NERVIX_RECORD_FIRST_FRAME=1`. Highlights are 8-bit sRGB luma in fixed regions: the left wall lamp (10,235)-(80,300), the right lamp (1525,395)-(1580,440), the door lamps (1180,340)-(1270,430), the dome top (1020,0)-(1110,60) and the right domes (1120,0)-(1600,100). "Clipped" means pixels with R, G and B all at 254 or above.

| exposure | WebGPU A01 | WebGL A01 | lamp p99 (max of 3) | dome max | clipped lamp/dome px | mean luma (GPU/GL) |
|---|---|---|---|---|---|---|
| 1.2311 (main) | 0.2337 | 0.2369 | 239.0 / 245.5 | 247.7 / 248.4 | 0 | 81.4 / 85.5 |
| **1.6** | **0.2436** | **0.2476** | 243.1 / 247.9 | 250.7 / 250.7 | 0 | 91.7 / 96.0 |
| 1.75 | 0.2519 | 0.2559 | 244.2 / 248.7 | 251.4 / 252.1 | 0 | 95.5 / 100.0 |

Clarity and halo at 1.6 vs 1.75 (single runs, the same frames as the table above). "Halo" is the mean luma of the lamp and dome region's pixels below its p99, i.e. the glow around the highlight rather than the highlight:

| exposure | backend | normalised lapVar whole / groundFar / groundNear | halo lampL / lampR / lampMid / domeTop |
|---|---|---|---|
| 1.2311 (main) | WebGPU | 0.319 / 0.542 / 0.178 | 214.9 / 160.4 / 120.2 / 103.7 |
| 1.6 | WebGPU | 0.384 / 0.859 / 0.252 | 222.2 / 170.8 / 132.3 / 115.3 |
| 1.75 | WebGPU | 0.383 / 0.862 / 0.257 | 224.7 / 175.3 / 136.2 / 119.3 |
| 1.2311 (main) | WebGL | 0.335 / 0.548 / 0.214 | 229.8 / 184.0 / 138.6 / 104.9 |
| 1.6 | WebGL | 0.419 / 0.978 / 0.308 | 234.6 / 192.9 / 150.5 / 116.8 |
| 1.75 | WebGL | 0.423 / 0.992 / 0.315 | 236.4 / 196.0 / 154.8 / 120.8 |

**Chosen: 1.6**, which is the plan's x1.3. The measurements show 1.6 beats main; they do not show that 1.6 beats 1.75 on any gate. What they do show:

- From 1.6 to 1.75, normalised sharpness is flat (−0.1% to +2.2%), while every halo rises by 2-5 code values and mean luma by 4. The extra A01 (+0.008) comes from brightening toward the painting's mean luma (127.7), which A01's histogram term rewards, not from detail.
- Neither exposure clips a lamp or dome pixel. The whole-frame clip share is 0.007% at every exposure; those pixels are the white HUD text.
- Keeping 1.6 over 1.75 is a judgement call on the glow (the left wall lamp's bloom spreads further over the wall at 1.75), not a measured failure of 1.75.

## Gate settings (app/e2e/baselines/first-frame.json, `clarity`)

- **Floors.** For each region and metric, the floor is the minimum over 4 runs of the accepted A1 + A2 frame (3 from one suite, 1 from another). A region fails below floor × (1 − 0.05); the run-to-run spread is under 1.5%. The first version of this gate took its floors from main × 0.9, which would have let an anisotropy revert pass; these floors lock in the A1 gain. In a third suite run (the final gated run below) the worst region sat at 0.996 of its floor.
- **Recorded controls** (`clarity.backends.<backend>.controls`, checked by `app/e2e/firstFrameBaseline.test.ts` in the unit suite): the median metrics of the A2-only frames (anisotropy 1) fail the `whole`, `groundFar` and `groundNear` floors on both backends; the A1-only frames (exposure 1.2311) fail the luma band and `hillFar`. The same test checks that the accepted frame passes and that the A01 baselines stay at or above 0.2338 / 0.2371.
- **Luma band.** The band is the shipped exposure's mean luma ± 6 (WebGPU 85.7-97.7, WebGL 90.0-102.0). Main's darker frame (81.4 / 85.5) would now fail the band: an intended exposure change moves the band.
- **Negative control** (every E2E run): a 1 px box blur of the captured frame must fail. On the main frames it fails all 10 checks per backend; for example, WebGPU `groundFar` lapVar drops from 1445 to 173.
- **Anisotropy probe** (every E2E run): every image texture of the drawn arrival GLB must be at the shared level, 16 on the GPU runs.
- The `groundFar` region has a walker crossing it; it is at the same place in the first settled frame of every run, which the spread above includes.
- **Repeats.** `NERVIX_FIRST_FRAME_RUNS=3` repeats each backend for baseline recording. Each repeat waits 61 s for the server's sign-up limiter, which allows a burst of 5 and then 1 per minute.

## Verification (after the review fixes)

- `pnpm exec tsc --noEmit` (app): clean.
- `pnpm test` (app): 722 passed, 0 failed (adds contrast normalisation, `anisotropyStats`, and the 7 baseline/controls tests).
- `python3 -m unittest discover -s blender/tests -p 'test_arrival_*.py'`: 30 passed (3 new for the view exposure).
- Full GPU E2E suite through the shared `run-e2e.sh`, `PW_GL=metal`, `NERVIX_FIRST_FRAME_RUNS=3`, gated with the new floors, the probe and the blur control on both backends: **78 passed, 3 skipped, 0 failed (9.9 min)**. A01 medians 0.2437 (WebGPU) / 0.2482 (WebGL), fps 59.9 / 59.9.
- The A1-only and A2-only measurement suites (recording mode, probe asserted): 78 passed, 3 skipped each.

## Verification (first pass)

- `pnpm exec tsc --noEmit` (app): clean.
- `pnpm test` (app): 712 passed, 0 failed. This includes 10 clarity tests: sharp beats blurred, monotonic in blur radius, deterministic, input not mutated, blurred copy fails, luma band, and a missing region is a failure. It also includes 5 anisotropy tests: clamp, renderer max on WebGL and WebGPU, every slot, shared textures counted once, idempotent and never lowered.
- Full GPU E2E suite through the shared `run-e2e.sh`, with `PW_GL=metal` and `NERVIX_FIRST_FRAME_RUNS=3`, gated (A01, clarity and the negative control on both backends): **78 passed, 3 skipped, 0 failed (9.6 min)**.
- The gated run on main, with clarity floors in place and before A1/A2: 78 passed, 3 skipped, 0 failed.
- The first recording run on main had 2 failures, both unrelated to rendering:
  - `controls.spec.ts` Shift+W ratio 2.23 (a timing flake, which passed in every later run);
  - a repeat first-frame run hit the sign-up limiter. The 61 s repeat wait now handles this.
