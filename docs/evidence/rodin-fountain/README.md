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
| First-frame score / median fps, WebGL | 0.2454 / 59.9 | 0.2433 / 59.9 |
| First-frame score / median fps, WebGPU | 0.2407 / 59.9 | 0.2403 / 59.9 |
| Crowd desktop fps, calls, tris | 60.3, 1648, 442,537 | 60.3, 1845, 502,253 |
| Crowd mobile fps, calls, tris | 60.3, 1448, 409,457 | 60.3, 1608, 482,633 |
| `nervix_arrival_square.glb` | 12,538,372 B | 14,909,360 B |
| GLB triangles | 166,703 | 201,837 |
| `fountain_tiers` triangles | 1,740 | 16,193 |

The raw numbers are in `before-fps.json` and `after-fps.json`.

Of the +35,134 GLB triangles, only +14,453 come from the fountain. The rest are builder drift already
on main: main's GLB was exported before `arrival_density.py` and `arrival_people.py` landed (7c647b7).
The rebuild adds the following:

| Added in the rebuild | Triangles |
| --- | --- |
| people_a13_merchant | 3,274 |
| people_a15_traveller | 3,154 |
| arcade_shop_fittings | 2,720 |
| people_a14_cafe_keeper | 2,584 |
| arcade_banners (change) | +1,611 |
| terrace_left_pots | 744 |
| casino_step_urns | 744 |
| arcade_shop_lantern_glow | 640 |
| dome windows (each) | +816 |

The rebuild also adds smaller urn and olive changes.

## Verification

The district blend sha256 is unchanged: `974bd13e0bab92c58a0548ac6c7ea740c48261df35fa118fb81fe31b35a597f3`.

| Suite | Result |
| --- | --- |
| Blender Python tests | 69 OK |
| App typecheck | exit 0 |
| App unit | 1023 / 1023 |
| Server | 1041 / 1041 |
| E2E (`PW_GL=metal`) | 106 passed, 4 failed, 3 skipped |

### E2E failures

- **`first-frame-quality.spec.ts:199`, clarity gate, WebGL and WebGPU.** The rebuilt frame is darker
  and softer than the A01 baselines, which may not be lowered.
  - WebGL: mean luma 83.7 against [90, 102]. hillFar and groundFar Tenengrad and Laplacian variance are
    5 to 30% under their baselines.
  - Cause: the rebuilt lightmap (8-part bake, 310 objects, scale 2.029 → 1.553) and the drift objects
    above. The new gate arch, dressing and people change the framing, and the near ground falls from
    luma 112.6 to 70.9. The fountain is not the cause, since it covers a small part of the frame.
- **`street-walk.spec.ts:200`, WebGL and WebGPU.** The mean player speed is 2.04, against an expected
  value above 4. The test checks walk and run speed and is unrelated to the GLB; it has not been
  checked on main.

**The regenerated outputs are not committed** because they fail the clarity gate. This covers the GLB,
manifest, lightmap and slice blend. The fountain source, asset and tests are committed.

## Inspection of the after frames

- Lower bowl: the upper bowl's arcs land on it, and its rim falls land in open basin water inside
  the wall. No water floats in mid-air.
- Lower rim: its falls read as a wide, glassy, blue-tinted curtain that hides most of the lower bowl's
  stone. They need a thinner or broken sheet.
- Stone: it takes the cream limestone tint and bakes without black patches on the visible faces.
