# Walk, sky and mouse-steer fixes (branch fix/walk-sky-mouse-steer)

Dan's report on the public demo (main daf4c45, WebGPU default on his Mac): uneven walking on
the street, "the middle weather is red, dark, and flickering", and a request to steer with the mouse.

## The red, dark, flickering middle: the fountain pool on WebGPU Ultra

The "middle weather" was the fountain water in the middle of the square. The sky was not the cause.
Ultra is the only tier that runs SSR, and it composited SSR with `blendColor`. three 0.187's SSRNode
writes the hit distance in metres into alpha, so the blend extrapolated the pool to black and to
saturated red, and every small change in depth made it flicker.

| Strip | |
|---|---|
| `pool-strip-before-webgpu-ultra.png` | main daf4c45: every 6th of 60 consecutive frames at the same pose |
| `pool-strip-after-webgpu-ultra.png` | after the fix: SSR added, and the pool writes depth |
| `pool-strip-reference-webgl-high.png` | WebGL High (no SSR), as the reference |
| `frame-before-after-webgpu-ultra.jpg` | full frames: before on top, after below |
| `pool-crop-{before,after}-webgpu-ultra.png` | crops that `e2e/frameRegions.test.ts` uses as the negative and positive controls |

Pool crop (510x130 px, 60 frames):

| Version | Dark pixels | Mean luma | Flickering pixels per frame |
|---|---|---|---|
| Before | 56.4% | 41.6 | 0.37% (max 0.85%) |
| After | 12.4% | 103.9 | 0.05% (max 0.45%) |
| WebGL High | 14.5% | 101.5 | 0.00% |

## Walking

Each presented frame was sampled during 10 s of W along a clear line west, from x = 12.5, z = 5:

| Backend and tier | Player speed CV | Camera speed CV | Camera-to-player distance | Avatar jitter (p95) | Tier changes |
|---|---|---|---|---|---|
| main, WebGPU Ultra (diagnosis) | 6.9% | 5.4% | 3.25 m standing, 3.74 walking, 4.06 running | n/a | 0 |
| fixed, WebGPU Ultra | 0.001% | 0.006% | 3.2498 m (sd 0.00004), 3.2472 m standing | 0.0001 px | 0 |
| fixed, WebGL High | 0.001% | 0.005% | 3.2498 m (sd 0.00003), 3.2512 m standing | 0.0001 px | 0 |

The numbers come from `street-walk-{webgpu,webgl}.json`, written by `app/e2e/street-walk.spec.ts`.

In the walk, turn and run probe, the largest one-frame camera move fell from 3.36 m to 0.51 m.
The 0.51 m is the anticipated boom pull-in, eased over several frames.

`street-walk-darkest-middle-*.png` is the frame whose lower middle was darkest. It shows a street
planter passing beside the camera: real content, identical on both backends. That is why the
spec's middle region starts at the horizon.

## Red checks

`e2e/helpers/frameRegions.ts` measures two kinds of red per region: the share of strongly red
pixels, and the colour cast (the median of R − G, which the plaza's crimson banners barely move).
The broken pool was caught by darkness, not by red (its red share was 3.7% against 6.5% when fixed),
so the red limits are set from the clean maxima in `street-walk-*.json` (`maxRed`, `maxWarmth`,
`start`) plus a margin. The pool and the still start pose of the street (`street-start-*.png`) are
the same every run, so they get tight limits. The walk's own frames change with the pose and keep
coarse limits. `frameRegions.test.ts` scales green and blue by 0.85, which gives a red cast that is
not darker, and checks that the pool and the start pose's sky and middle are flagged for red and
not for darkness.

## Verification after merging main (6ddd8cf)

`compare.png` (WebGPU on Metal, 1280x720, fixture session on a private E2E stack, before = origin/main 6ddd8cf):

- Street sky, Low tier (far 552 m), camera at x = -42.5 looking east: on main the origin-centred
  513 m dome is clipped past the far plane, which leaves a flat background wedge on the horizon
  between the end buildings (zoomed row). After: the dome stays inside the far plane. 60.2 fps both.
- Mouse steering, Ultra, W held and the cursor moved to 0.6 right: after, the yaw turns
  -16.4, -24.2, -24.7, -24.8, -24.8, -24.8 degrees over 2.7 s and settles; before, it stays 0.0.
  60.4 fps walking after, 60.3 before.

| Check | Result |
|---|---|
| typecheck (`app`) | clean |
| app unit tests (`pnpm test`) | 823 passed, 0 failed |
| server suite | 809 passed, 0 failed (the install.sh precompress check now reads `lib.sh deploy_build`) |
| full GPU E2E (`e2e.log`) | 92 passed, 3 skipped, 0 failed (8.9 min) |
| crowd, 100 bots | desktop 60.3 fps, mobile emulation 60.2 fps |
| first frame (Q1) | WebGPU score 0.2431, WebGL 0.2474 |

### After merging main ccb912c (1598160)

Typecheck clean; app unit 852/852; server 931/931; full GPU E2E 94 passed, 3 skipped (9.2 min).
