# AV1 avatar runtime: verification at b0d9e15

Branch feat/av1-avatars, merged with origin/main (e0a9214, includes PR #24 and M4). The fountain pool and
SSR composite are main's (app/src/render/webgpu/postPipeline.ts is identical to main); the camera rig,
PlayerController and movement timing are main's. Only the avatar-specific interior framing in
cameraRig.ts and the DEV scene hook in SceneView.tsx are layered on top.

## Totals at HEAD

| Check | Result |
| --- | --- |
| typecheck (app, tsc --noEmit) | clean |
| app unit suite (pnpm test) | 923 tests, 923 pass, 0 fail |
| server suite (pnpm test) | 985 tests, 985 pass, 0 fail (one run of 986 showed 1 failure while the E2E server was starting up; two reruns were clean) |
| full GPU E2E (PW_GL=metal, WebGPU, ultra tier) | 99 passed, 3 skipped, 0 failed |

Pool luma on WebGPU: fountain mean luma 129.8, dark fraction 0 (avatar-look spec); the first-frame
quality spec passes on webgl and webgpu.

## Player screenshots, WebGPU, 1672x941, origin/main vs HEAD

Median fps (4 s window arrival, 3 s window walking), headless Metal: main 59.9 / 59.9, HEAD 59.9 / 59.9
(both pinned to the display refresh).

| View | origin/main | HEAD |
| --- | --- | --- |
| A01 arrival frame | player-before-a01-arrival.png | player-after-a01-arrival.png |
| Default play camera, standing | player-before-play-idle.png | player-after-play-idle.png |
| Default play camera, walking | player-before-play-walking.png | player-after-play-walking.png |

The pool reads the same in both: the difference is the 1.8 m skinned K1 figure in place of the capsule.
Other evidence here: after-*.png (E2E run), e2e logs from earlier runs.
