# Clarity phase A: A0 gate, A1 anisotropy, A2 exposure

Branch `feat/clarity-a` from `origin/main` `daf4c45`. The items come from the clarity plan, items A0 to A2. The frames are the first untouched frame from `app/e2e/first-frame-quality.spec.ts` at 1672x941, DPR 1, `PW_GL=metal`, on WebGPU Ultra and WebGL High.

- `compare.png`: before | after for WebGPU (top) and WebGL (bottom), at 0.3 scale.
- `groundfar-webgpu-1to1.png`: the gate's `groundFar` region (x 560-1100, y 520-640) at 1:1 on WebGPU, before | after. This is where the anisotropy shows.

## What changed

| Item | Change | Files |
|---|---|---|
| A0 | Clarity gate beside A01. Per-region Laplacian variance and Tenengrad floors, plus a whole-frame mean-luma band for each backend. A 1 px box-blurred copy of the frame must fail the gate (negative control). The A01 baselines are unchanged. | `app/src/quality/clarityMetrics.ts` (+ test), `app/e2e/first-frame-quality.spec.ts`, `app/e2e/baselines/first-frame.json` (new `clarity` key) |
| A1 | Anisotropy 16, clamped to the renderer maximum (WebGL `capabilities.getMaxAnisotropy()`, WebGPU `getMaxAnisotropy()` = 16). It applies to every image slot (map, normal, roughness, metalness, lightMap, ao, emissive, alpha, ...) of the arrival GLB, the OpenPoker salon and facade (both through `useLitClone`), the K2 houses and the K3 product kit. PlazaDressing and MerchantHouse used a hard-coded 4 and now use the shared value. | `app/src/render/textureAnisotropy.ts` (+ test), `app/src/render/useTextureAnisotropy.ts`, `metalReflection.ts`, `MerchantHouse.tsx`, `ProductDisplays.tsx`, `PlazaDressing.tsx` |
| A2 | `lighting.view.exposure` goes from 1.2311 to 1.6 (x1.30, +0.378 EV). The exporter carries the lift as `GAME_EXPOSURE_LIFT`, so a re-export keeps it. | `app/public/slice/manifest.json`, `blender/scripts/export_arrival_slice.py` |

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

The fps is the median rAF rate over 3 s. In this headless harness it is capped at the display cadence (60), so it shows that the 60 fps floor holds before and after, not how much headroom is left. The plan's uncapped audit measured A1 at 0 fps within noise.

The run-to-run spread is under 3% on every region and under 0.0005 on A01.

## A2: how 1.6 was chosen

Each row is a single suite run with A1, `NERVIX_RECORD_FIRST_FRAME=1`. Highlights are 8-bit sRGB luma in fixed regions: the left wall lamp (10,235)-(80,300), the right lamp (1525,395)-(1580,440), the door lamps (1180,340)-(1270,430), the dome top (1020,0)-(1110,60) and the right domes (1120,0)-(1600,100). "Clipped" means pixels with R, G and B all at 254 or above.

| exposure | WebGPU A01 | WebGL A01 | lamp p99 (max of 3) | dome max | clipped lamp/dome px | mean luma (GPU/GL) |
|---|---|---|---|---|---|---|
| 1.2311 (main) | 0.2337 | 0.2369 | 239.0 / 245.5 | 247.7 / 248.4 | 0 | 81.4 / 85.5 |
| **1.6** | **0.2436** | **0.2476** | 243.1 / 247.9 | 250.7 / 250.7 | 0 | 91.7 / 96.0 |
| 1.75 | 0.2519 | 0.2559 | 244.2 / 248.7 | 251.4 / 252.1 | 0 | 95.5 / 100.0 |

**Chosen: 1.6**, which is the plan's x1.3.

- At 1.6, both backends' A01 scores rise by about 0.01, every clarity region rises, and no lamp or dome pixel clips.
- At 1.75, A01 rises further, but the dome highlight comes within 3 code values of white, and the near-left lamp's bloom halo spreads visibly over the wall.
- A01's histogram term rewards any brightening toward the painting's mean luma (127.7). Past this point, the extra A01 gain comes from the wash the plan warns about, not from clarity.
- The whole-frame clip share is 0.007% at every exposure. Those pixels are the white HUD text, not the scene.

## Gate settings (app/e2e/baselines/first-frame.json, `clarity`)

- **Floors.** For each region and metric, the floor is the minimum over all main runs (6 WebGPU, 5 WebGL). A region fails below floor × (1 − 0.10). The floors come from main on purpose: the A1 + A2 frame clears them by 8-95%. Any blur that brings a region back below main's level fails.
- **Luma band.** The band is the shipped exposure's mean luma ± 6 (WebGPU 85.7-97.7, WebGL 90.0-102.0). Main's darker frame (81.4 / 85.5) would now fail the band: an intended exposure change moves the band.
- **Negative control.** On the main frames, a 1 px box blur fails all 10 checks per backend. For example, WebGPU `groundFar` lapVar drops from 1445 to 173.
- **Repeats.** `NERVIX_FIRST_FRAME_RUNS=3` repeats each backend for baseline recording. Each repeat waits 61 s for the server's sign-up limiter, which allows a burst of 5 and then 1 per minute.

## Verification

- `pnpm exec tsc --noEmit` (app): clean.
- `pnpm test` (app): 712 passed, 0 failed. This includes 10 clarity tests: sharp beats blurred, monotonic in blur radius, deterministic, input not mutated, blurred copy fails, luma band, and a missing region is a failure. It also includes 5 anisotropy tests: clamp, renderer max on WebGL and WebGPU, every slot, shared textures counted once, idempotent and never lowered.
- Full GPU E2E suite through the shared `run-e2e.sh`, with `PW_GL=metal` and `NERVIX_FIRST_FRAME_RUNS=3`, gated (A01, clarity and the negative control on both backends): **78 passed, 3 skipped, 0 failed (9.6 min)**.
- The gated run on main, with clarity floors in place and before A1/A2: 78 passed, 3 skipped, 0 failed.
- The first recording run on main had 2 failures, both unrelated to rendering:
  - `controls.spec.ts` Shift+W ratio 2.23 (a timing flake, which passed in every later run);
  - a repeat first-frame run hit the sign-up limiter. The 61 s repeat wait now handles this.
