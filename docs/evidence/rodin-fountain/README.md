# Rodin fountain centrepiece (A01): before and after

The lathe fountain tiers in the A01 arrival plaza were replaced with the Hyper3D Rodin classical
limestone centrepiece (`blender/assets/fountain/`). The centrepiece is fitted to the existing basin by
`blender/scripts/arrival_fountain_fit.py` and imported by `blender/scripts/arrival_fountain_rodin.py`.
Rodin credit spent: **0.5** (one generation, made before this branch; no generation during the build).

## Images

| | Before (main GLB) | After (rebuilt GLB) |
| --- | --- | --- |
| A01 view | `before.png` | `after.png` |
| Close view | `before-close.png` | `after-close.png` |
| First frame, WebGL | `before-first-frame-webgl.png` | `after-first-frame-webgl.png` |
| First frame, WebGPU | `before-first-frame-webgpu.png` | `after-first-frame-webgpu.png` |

## Fit (metres; measured on the fitted mesh vs target)

| Landmark | Measured | Target |
| --- | --- | --- |
| Lower lip radius / z | 2.301 / 1.78 | 2.30 / 1.78 |
| Upper lip radius / z | 0.801 / 2.6885 | 0.798 / 2.6885 |
| Top (finial) | 3.407 | 3.407 (lathe was 2.46) |
| Base | 0.42 | 0.42 (pool floor) |

Section z scales: lower 1.967, stem 1.1, upper 1.6. The water discs sit at z 1.743 (r 1.964) and
z 2.695 (r 0.728), inside the bowls.

## Frame rate and size

| | Before | After |
| --- | --- | --- |
| First-frame score / median fps, WebGL | 0.2454 / 59.9 | 0.2657 / 59.9 |
| First-frame score / median fps, WebGPU | 0.2407 / 59.9 | 0.2631 / 59.9 |
| Crowd desktop fps, calls, tris | 60.3, 1648, 442,537 | 60.3, 1797, 466,957 |
| Crowd mobile fps, calls, tris | 60.3, 1448, 409,457 | 60.2, 1536, 443,649 |
| `nervix_arrival_square.glb` | 12,538,372 B | 14,864,852 B |
| GLB triangles | 166,703 | 181,913 |
| `fountain_tiers` triangles | 1,740 | 16,193 |

The raw numbers are in `before-fps.json` and `after-fps.json`. The shipped GLB sha256 is
`eba26857c924e3f65dc664fbaf05c3072a7b00c5fb45fdbff6beb5e570bee8ff`.

Of the +15,210 GLB triangles, +14,453 come from the fountain. The remaining +757 is small builder drift
from main's older export (people, arcade fittings and pots that landed in 7c647b7).

## What the rebuild changed besides the fountain

The first rebuild failed the A01 clarity gate (darker, softer frame). The fixes, all in the Blender
scripts and pinned by `blender/tests/test_arrival_calibration.py`:

- **Arch, sky and bake keep main's shipped values.** The end arch stays the low pierced three-bay gate
  (attic top at most 8.1 m), the sky fill stays at 0.72, and the lightmap bake is 2048 px at 48 samples
  with no smoothing pass. Unshipped script edits (12.6 m arch, sky 0.45, smoothed 4096 bake) had
  reddened the sky band and blurred the far paving.
- **Warm cobbles read at distance.** Dark grout `#2A1A12`, setts 18 per tile, grout width 0.11 and
  stones lifted by 1.12 keep the far paving sharp without darkening the frame.
- **Fountain water.** The lower-rim curtain is opened into a thin broken sheet, so the bowl stone shows,
  and the stem is taller.
- **Brighter bake.**
- **Test capture fix.** `street-walk.spec.ts` hides toasts and overlays before its pool and start-pose
  captures. The earlier "sky flicker" was a toast in the frame.

Clarity on the shipped GLB (floors and luma bands unchanged):

| | groundFar Tenengrad | Floor | Mean luma | Band |
| --- | --- | --- | --- | --- |
| WebGPU | 34,833 | 30,766 | 87.69 | 85.7–97.7 |
| WebGL | 37,507 | 29,831 | 91.61 | 90–102 |

## Verification

The district blend sha256 is unchanged: `974bd13e0bab92c58a0548ac6c7ea740c48261df35fa118fb81fe31b35a597f3`.

| Suite | Result |
| --- | --- |
| Blender Python tests | OK |
| App typecheck | exit 0 |
| App unit | 1025 / 1025 |
| Server | 1041 / 1041 |
| E2E (`PW_GL=metal`) | 110 passed, 0 failed, 3 skipped (12.0 min) |

Steadiness checks failed once under GPU contention from another process and passed 6/6 when re-run
serially. No limit was loosened.

## Inspection of the after frames

- Lower bowl: the upper bowl's arcs land on it, and its rim falls land in open basin water inside
  the wall. No water floats in mid-air.
- Lower rim: the falls are a thin broken sheet; the bowl's limestone shows through.
- Stone: it takes the cream limestone tint and bakes without black patches on the visible faces.
- `after-close.png` is from the earlier bake, before the curtain and bake fixes. The other after
  images are from the shipped GLB.
