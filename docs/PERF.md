# Measured performance — 2026-11-28

Method: headless Chrome 158 + CDP, app on Vite, district loaded, 180 requestAnimationFrame
frames timed in-page, `?enter=1` deep link.

| Renderer | FPS | Note |
|---|---|---|
| **GPU (Metal, default headless)** | **60** | vsync-capped; the real Mac Studio path |
| SwiftShader (software) | 22–27 | CPU rasteriser, not representative |

Frame capture at 756×469: 1,068+ distinct colours, ~98% non-background — geometry is drawing.

Optimisations applied: static meshes joined per chunk, small props no longer cast shadows,
shadow map 1024, DPR capped at 1.5, sphere/cylinder segments reduced.

Bundle: app shell 17.15 kB (5.63 kB gzip); three.js 1168 kB lazy on entry.

## Presence transport (C4) — 2026-11-28

Method: `cd server && node scripts/presence-load.mjs --spawn --bots 50,100,200 --seconds 10 --hz 10`.
The script starts `src/index.mjs` in demo mode (no database) on a free loopback port (here 62039). It never
uses the E2E port 28797 that the plan row names: that port belongs to the E2E runs, which a concurrent
workflow owns, so the script refuses it. It then opens N bot sockets on the plaza. Each bot moves at 10 Hz,
starting at a random phase inside its first 100 ms so the bots' timers do not line up with the server tick. Mac Studio, Node v26.13.0, bots and server on the same machine. Server CPU and RSS come from
`ps` sampled every 500 ms (the macOS `%cpu` column is a decaying average, so read it as a rough figure).

| Bots | Joined | Join p50 / p95 (ms) | Move→delta echo p50 / p95 / p99 (ms) | Frames per bot per s | KB per bot per s | Server CPU avg | Server RSS max | Errors |
|---|---|---|---|---|---|---|---|---|
| 50 | 50 | 6.8 / 7.0 | 61.9 / 105.3 / 109.5 | 9.9 | 78.3 | 2.7% | 69 MB | 0 |
| 100 | 100 | 2.3 / 3.1 | 66.2 / 106.0 / 116.0 | 9.8 | 154.2 | 3.1% | 78 MB | 0 |
| 200 | 200 | 2.0 / 3.0 | 69.4 / 113.9 / 149.4 | 9.6 | 300.7 | 3.8% | 79 MB | 0 |

How to read it:
- **Frames are flat at about 10 per bot per second.** Snapshots go out on the 10 Hz tick, one `delta` per
  room, whatever the move rate. Before C4, every accepted move sent a full room snapshot to every member,
  so frames grew with N² (read from the C3 code; the C3 build was not load-tested).
- **Echo latency is bounded by the tick.** A move waits at most one tick (100 ms) before its delta, so with
  random bot phases the p50 sits a little above half a tick (62, 66 and 69 ms) and grows slowly with N.
  p95 stayed near one tick; p99 reached 149 ms at 200 bots. An earlier run without phase offsets gave
  p50s of 88.6 / 31.2 / 94.1 ms, which only showed how the bot timers lined up with the tick.
- **Bandwidth is still linear in the room size.** Every bot moves every tick, so each delta carries all N
  players (about 160 bytes each). At 200 bots that is about 313 KB/s per client, or about 61 MB/s of
  server egress in total. That is acceptable on loopback but too much for mobile clients in a full room.
  If C6 or later needs more headroom, the next steps are interest management (send only players within a
  radius) and quantised or binary positions. Neither is built.

Transport settings (all defaults can be overridden by options or the environment, and out-of-range values
are ignored):

| Setting | Default | Environment |
|---|---|---|
| Tick (snapshot rate) | 100 ms (10 Hz) | `PRESENCE_TICK_MS` (10–1000) |
| Heartbeat (ping; a socket silent for a whole heartbeat is terminated) | 15 s | `PRESENCE_HEARTBEAT_MS` (1000–120000) |
| Room capacity | 200 | `PRESENCE_ROOM_CAPACITY` (1–5000) |
| Open sockets | 400 | `PRESENCE_MAX_CONNECTIONS` (1–20000); the API's own cap on all connections, `NERVIX_API_MAX_CONNECTIONS` (1024), must be at least this plus 64 or the server refuses to start |
| Move token bucket | burst 20, 20/s | option only |
| Emote token bucket | burst 3, 1/s | option only |
| Origin allow-list | same host and loopback | `PRESENCE_ALLOWED_ORIGINS` (comma list) |
| Unread backlog per socket (past it, the socket is terminated, even if it keeps sending) | 1 MB | option only (`maxBufferedBytes`) |

## Crowd rendering (C6) — budget, 2026-11-28

Status: **mounted and measured.** `RemoteCrowd` is mounted in `scene/SceneView.tsx`. The C6 E2E
(`app/e2e/crowd.spec.ts`) passed in every recorded run, with 100 bots in the plaza room:

| Run (log in `docs/evidence/slice/`) | View | FPS | Total | Full | Impostor | Labels | Shadow casters |
|---|---|---|---|---|---|---|---|
| `e2e-w5-green.log` | desktop 1280×800 | 60.4 | 100 | 30 | 70 | 12 | 8 |
| `e2e-w5-green.log` | mobile emulation 390×844 @2x | 60.2 | 100 | 30 | 70 | 12 | 8 |
| `e2e-merge-main-green.log` | desktop | 60.3 | 100 | 30 | 70 | 12 | 8 |
| `e2e-merge-main-green.log` | mobile emulation | 60.3 | 100 | 30 | 70 | 12 | 8 |
| `e2e-zoom-green.log` | desktop | 60.3 | 100 | 30 | 70 | 12 | 8 |
| `e2e-zoom-green.log` | mobile emulation | 60.3 | 100 | 30 | 70 | 12 | 8 |

Screenshots: `crowd-labelled-desktop.png`, `crowd-labelled-mobile.png`.

How to read it:
- Every tier sits exactly on its cap (30 full, 12 labels, 8 shadow casters), and full + impostor = total.
- FPS is the vsync cap. These runs used the GPU (Metal) path: the post chain only mounts on a hardware
  GPU, and its output pass is what produced the `calls: 1` readings below. SwiftShader runs the
  district at 22–27 FPS.
- "Mobile emulation" is a phone-sized viewport with touch on the Mac Studio's GPU. It is **not** a phone
  measurement, so it does not settle the mobile frame-rate floor (decision D14).

### Crowd draw calls, measured 2026-11-28

The runs above report `calls: 1, triangles: 1`, which is not a measurement. The hook read
`renderer.info` after the frame's last render pass: the EffectComposer output pass in
`scene/ArrivalAmbientOcclusion.tsx`, which draws one full-screen triangle. The hook now counts real
draws. `world/drawCounter.ts` wraps each crowd object's `onAfterRender`/`onAfterShadow`, and
`renderer.info` accumulates over the whole frame in DEV (`autoReset` off, reset once per frame).

Measured with 100 bots on the GPU on both backends. WebGPU is the default on a hardware GPU since #14
(`render/backend.ts`); WebGL is the fallback and the pre-#14 path.

| Backend (log in `docs/evidence/slice/`) | View | FPS | Crowd main-pass calls | Crowd shadow calls | Whole-frame calls | Whole-frame triangles |
|---|---|---|---|---|---|---|
| WebGPU, three 0.187 (`e2e-crowd-calls-webgpu-green.log`, suite 69 passed / 3 skipped) | desktop 1280×800 | 60.3 | 54 | 6 | 1,479 | 346,271 |
| WebGPU | mobile emulation 390×844 @2x | 60.2 | 51 | 6 | 1,279 | 320,985 |
| WebGL, three 0.170 (`e2e-crowd-calls-green.log`, suite 67 passed / 3 skipped) | desktop | 60.3 | 96 | 12 | 2,920 | 717,440 |
| WebGL | mobile emulation | 60.3 | 90 | 12 | 2,524 | 666,188 |

On WebGPU the frame figure is `info.render.drawCalls`. Its `info.render.calls` counts `render()` calls
since start and is never reset (`world/drawCounter.ts` `frameDrawCalls` picks the right field). WebGPU
draws the scene once (its post pipeline needs no second scene pass) and uses one shadow map. The WebGL
post chain draws the scene twice (scene pass + GTAO normal pass) and uses two shadow maps.

Where the 96 WebGL desktop crowd calls come from (one-off per-object breakdown over two frames). On WebGPU the same objects are drawn in one pass: 13 + 30 + 11 labels = 54.

| Objects | Count | Passes | Calls per frame |
|---|---|---|---|
| Instanced parts (near 6, mid 6) and the impostor | 13 meshes | 2 (scene pass + GTAO normal pass) | 26 |
| Contact-shadow decals (`RemoteCrowdShadows.tsx`) | 30 meshes, one per full-detail figure | 2 | 60 |
| Name labels (sprites) | 10 of 12 drawn (frustum-culled) | 1 | 10 |
| Shadow maps: near parts | 6 meshes | 2 shadow maps | 12 (shadow) |

How it compares with the design budget below:
- **The crowd is bounded**, since none of these numbers grows with the room. `crowd.spec.ts` asserts
  `crowdCalls ≤ 2 × (13 + 30) + 12 = 98` and `crowdShadowCalls ≤ 2 × 6 = 12` with 100 bots. That is the
  two-pass WebGL bound, so it also holds for the one-pass WebGPU path.
- **The original "at most 25" budget left out two costs.** Every mesh is drawn twice under the post
  chain, and the contact-shadow decals are one mesh each. The decals are 60 of the 96 calls. Instancing
  them (one mesh, 30 instances) would bring the crowd to about 2 × 14 + 12 = 40 on WebGL, or 14 + 12 = 26
  on WebGPU.
- **The crowd is 3–4% of the frame.** The frame itself is about 1,480 calls on WebGPU (2,920 on WebGL,
  about 1,460 per pass). The scene, not the crowd, is the draw-call cost to address in V4 (draw-call
  budget, instancing).

The budget below is what the code was designed to hold. The measured numbers above take precedence.

Code: `app/src/world/remoteCrowd.ts` (pure: interpolation and LOD plan, 21 unit tests) and
`app/src/world3d/RemoteCrowd.tsx` with `RemoteCrowdParts.tsx` and `RemoteCrowdLabels.tsx` (three.js).

Interpolation:
- Each presence sample (10 Hz tick) starts a tween from the pose drawn now to the sample, lasting one
  tick (`INTERP_MS` = 100 ms). Motion is continuous and never jumps back; the cost is up to one tick of
  extra display latency on top of the C4 echo latency.
- Yaw takes the shortest arc (170° → −170° turns 20°). There is no `seq` on the wire (C9 `PUBLIC_FIELDS`:
  id, name, preset, place, x, z, yaw), so the crowd relies on in-order arrival on the one socket: the latest
  sample wins, and a repeated pose keeps the running tween.
- Facing: presence `yaw` is the look yaw (forward = (−sin, −cos), yaw 0 looks toward −z). The crowd figure
  looks along local +z, so the body rotation is `bodyYaw = yaw + π`, converted once on ingest (unit-tested).
- A jump over `SNAP_DISTANCE` (6 m) or a place change snaps instead of sliding. Non-finite samples are dropped.

Level of detail, decided every frame from the camera position, nearest first:

| Tier | Who | Draw calls | Shadows |
|---|---|---|---|
| Full detail, near | the full-detail players within 8 m, at most 8 | one skinned K1 figure each (`SkinnedAvatar`, the player's own preset, animated by the locomotion blend): at most 8 calls each, one per material (the 6-part instanced pawn until the kit loads) | yes (the only crowd shadow casters) |
| Full detail, mid | the rest of the 30 nearest within 25 m | one `BatchedMesh` per K1 material slot (8) holding every preset shape at every crowd pose; each player picks its shape and gait frame per frame (the pawn's 6 instanced parts until the kit loads) | no |
| Impostor | everyone else (beyond 25 m, or past the 30 cap) | 1 instanced 1.8 m capsule tinted with the tunic colour | no |
| Labels | full-detail players within 15 m, at most 12 | 1 sprite each (canvas text, one texture per name) | — |

- Thresholds hold a 1 m hysteresis, so a player standing on a boundary does not flicker between tiers.
- **Crowd draw calls are bounded**, whatever the room size (cap 200). Per main pass, with the K1 kit: at
  most 8 skinned near figures x 8 materials = 64, 8 batched mid meshes, 1 impostor mesh, one
  contact-shadow decal per full-detail figure (30) and 12 labels, plus the near figures' shadow passes
  (at most 64 per shadow map). With the pawn stand-in: 13 meshes + 30 decals + 12 labels per pass and 6
  shadow calls per shadow map (see "Crowd draw calls, measured" above, which predates AV1's K1 crowd).
  Measured after merging main into AV1 (2026-11-29, WebGPU Ultra, 100 bots, `e2e/crowd.spec.ts`): 160-170
  crowd main-pass calls and 58-63 crowd shadow calls (8 skinned near figures, about 7.5 meshes each).
  WebGPU draws each near skinned K1 mesh twice in its one scene pass (per-object count; cause not found:
  not the double-sided split, which three 0.187 applies to transparent materials only, and the K1
  materials are opaque), and everything else once. The spec bounds it at 2 x (64 + 8 + 1 + 30) + 12
  = 218 main and 2 x 64 = 128 shadow calls, which also covers WebGL's two passes and two shadow maps.
  The old `RemotePlayers.tsx` drew 8 meshes per player with
  their own geometry and materials, all casting shadows: 800 calls (and 600 shadow calls) at 100 players.
- Mid-tier geometry is baked once per kit: 6 preset shapes (the distinct part lists of the 6 presets) x
  11 poses (idle, 6 walk frames, 4 run frames, `CROWD_POSES` in `world/locomotion.ts`), one indexed
  geometry per material slot, in 8 batches with 8 materials. Per-instance colour comes from the preset,
  plus one label texture per distinct name (unused textures are freed past 64).
- Triangles: a full-detail K1 figure is about 3.15k triangles (the pawn about 1.1k), an impostor about 100.
  30 full + 170 impostors ≈ 112k triangles.
- AV1 (2026-11-29): every full-detail remote player keeps the shape of its own preset (a burgundy player is
  a long robe with a bob and a satchel, not the teal knee tunic). Near players are skinned K1 figures with
  planted feet; mid players step through baked walk and run frames by their own speed (measured between
  presence samples, `remoteCrowd.ts` `speed`) and phase (`crowdBatch.ts`, `RemoteCrowdK1.tsx`), at the one
  1.8 m figure height. The first AV1 cut (one teal shape posed at idle t=0 for everyone, gliding) is gone.
- Crowd meshes ignore raycasts, so doors and props behind players stay clickable.

Not covered here: bandwidth
headroom (interest management, quantised positions) is still the open C4 note above.

To re-measure: `PW_GL=metal ... pnpm exec playwright test e2e/crowd.spec.ts`.
It prints `[crowd] {...}` lines (fps, calls, triangles and tier counts) for desktop and mobile emulation
and writes `docs/evidence/slice/crowd-labelled-{desktop,mobile}.png`. `calls` is read from
`renderer.info` in the frame loop, so it is the previous frame's last render pass; if post-processing
renders several passes, read it as a lower bound.

### Skinned avatar (C7) — budget, mounted, not measured separately, 2026-11-28

- `world3d/SkinnedAvatar.tsx` (mounted for the local player through `player/LocalAvatar.tsx`) draws the K1 pedestrian (`kits/k1/k1_pedestrian.glb`, about 2.5–3.4k
  triangles per preset, 18 joints) with one `AnimationMixer` per avatar and three always-playing actions
  (idle, walk, run) whose weights come from `world/locomotion.ts`. CPU cost is one mixer update per avatar
  per frame; the GLB is loaded once (`useGLTF` cache) and cloned per avatar with `SkeletonUtils.clone`. The
  K1 manifest is fetched and parsed once for all avatars (`world3d/k1Dress.ts`, cached promise; a failure is
  retried by the next avatar). `scene/Pedestrians.tsx` still keeps its own copy until the fidelity lane
  imports `useK1Kit`/`dressK1` from there.
- Foot slide: the K1 walk (22 frames, 1.4 m/s) and run (18 frames, 3.6 m/s) are authored with two-bone IK so
  a planted foot moves backward at exactly the clip's `speed_mps` (`blender/scripts/k1_anim.py` `_gait`); the
  old sinusoidal legs kept a grounded foot moving (planted-foot speed p10 0.26 m/s at 1.4 m/s, 0.69 at 4.2).
  Walk plays alone up to 1.82 m/s (cap 1.3x), blends into run up to 3.6 m/s, and run carries CT1 walking
  (4.2 m/s, 1.17x: a jog) and running (7.14 m/s, 1.98x). `app/src/world3d/k1Gait.test.ts` measures the
  planted foot on the shipped GLB through the locomotion blend: p10 under 0.1 m/s at 1.4, 4.2 and 7.14 m/s.
- Skeletons: `dressK1` rebinds every primitive of a copy to one skeleton and merges the shown primitives into
  one skinned mesh per material (`world3d/skinnedMerge.ts`): one bone palette and at most 8 calls per figure
  (the plaza had 132 skeletons for 6 figures before).
- Draw calls: one per material the preset shows (at most 8) plus their shadow passes. Recoloured materials and
  merged geometries are created per avatar and disposed on unmount (`DressedK1.dispose`).
- Mounted cap: the local player plus the 8 nearest remote players skinned (the C6 near/shadow tier, 8 m);
  the rest stay batched and impostors (at most 64 extra calls).
- To measure after mounting: read `__nervixCrowd.crowdCalls` with and without the skinned near tier.

### Fixture walkers and merchant NPCs (C8) — budget, mounted, not measured separately, 2026-11-28

- `server/scripts/fixture-walkers.mjs` (DEMO only) adds at most 8 presence sockets (default 6) moving at 5 Hz
  at 1.4 m/s: about 30 moves per second into the plaza room, well inside the C4 load runs above (100 bots at
  10 Hz). They render as ordinary remote players through the C6 crowd tiers, so they count against its caps.
- Seeding is opt-in and separate from the slice fixtures: after `node seed/slice-fixtures.mjs`, run
  `NERVIX_WORLD_SLICE=1 node seed/walker-fixtures.mjs` (same DATABASE_URL), then the walker service.
- Guard limitation: the slice / live-payments / production checks read the walker's own environment; the
  server's `/health` only reports the hard-coded `DEMO_MODE`. Run the walkers from the server's shell
  environment until `/health` reports the server's real payment mode and NODE_ENV.
- `world3d/MerchantNpcs.tsx` (mounted in `scene/SceneView.tsx`) draws one idle K1 skinned NPC per street house with a manifest plot
  (7 directory houses today, 6 on the street) plus one two-line label sprite each: 3–5 calls per NPC, so
  about 36 calls with 6 street NPCs. NPCs stand inside their houses, so most are occluded from the plaza;
  if the budget is tight the scene wave can mount them only near the player or only inside the house room
  (`InteriorMerchantNpc`, one NPC).
- To measure after mounting: `__nervixCrowd.crowdCalls` and `__nervixCrowd.frameCalls` with and without
  `<MerchantNpcs>`, with the walkers running.

### WebGPU Ultra reflections (SSR) on the fountain pool, 2026-11-29

On Ultra (the only tier with SSR), the fountain basin rendered black. The avatar-look spec now
checks it: it measures the mean luma of the fountain's screen region and its share of near-black
pixels in the walker capture.

| Run (Ultra unless named) | Fountain luma | Dark share |
|---|---|---|
| SSR on, composited over the frame by its alpha (before) | 7.8 to 9.2 | most of the region |
| High tier (no SSR) | 108 | 0 |
| Ultra with SSR computed but not blended | 114 | 0 |
| Composited, misses gated by luminance | 33 | 0.48 |
| Same, also masked by the full-resolution pool metalness | 60 | 0.37 |
| Added (colour × alpha × pool mask), AV1's fix before the merge | 156 | 0 |
| **Added (colour only, main's PR #24 fix), shipped after merging main** | **129.9** | **0** |

Cause, before the merge: SSRNode's half-resolution alpha is blurred well past the pixels its rays hit, and its colour
there is black. These were the rays under the transparent pool, which then wrote no depth of its
own, and the misses. `blendColor` composited that black over the lit water. Main fixed the same pool
independently (PR #24, `2a768cd`): three 0.187's SSRNode alpha is the hit distance in metres, not an
opacity, so the reflection's already weighted colour is added (`postPipeline.ts`,
`ssrComposite.test.ts`) and the pool writes depth so SSR traces from the water surface. Merging main
into AV1 kept main's fix and dropped AV1's `blendReflections` (colour × alpha × full-resolution pool
mask): with main's fix the avatar-look fountain check reads luma 129.9 with no dark pixels, and
`e2e/street-walk.spec.ts` passes its pool dark/red/flicker check on both backends.
The spec's limits are mean luma ≥ 45 and a dark share ≤ 0.2.

## First-draw stall (Q1-rest)

Entering the square used to freeze the page while the first frame built every material's pipeline.
`app/e2e/first-draw-stall.spec.ts` measures the longest gap between two animation frames from the
canvas appearing until one second after the square is first drawn, with a fresh player entering
through the gate. Studio (M-series), `PW_GL=metal`, DEV build, 1280 x 720. "4x" is DevTools CPU
throttling, to stand in for a laptop.

| Backend | CPU | Before | After |
|---|---|---|---|
| WebGPU (Ultra) | 4x slower | 2683 ms | 650 to 850 ms (5 runs) |
| WebGPU (Ultra) | full speed | 500 ms | 150 ms |
| WebGL (High) | 4x slower | 1100 ms | 570 to 730 ms (5 runs) |
| WebGL (High) | full speed | 467 ms | 167 ms |

"Before" is `main` at `fd701b3`, one run each. Evidence: `docs/evidence/q1/first-draw-stall-<backend>.json`.
The machine was not idle (load average 10 to 25). One run under that load showed gaps of up to 9 s
after the square was drawn; it did not recur in five more runs and its cause was not established.

What changed (`app/src/scene/arrivalCompile.ts`):

- The scene is compiled with three's `compileAsync` before its first draw, while the canvas runs on
  demand and draws nothing. `compileAsync` yields to the page every 8 ms, so the loading bar and
  input stay live.
- The compile runs for the target the scene is really drawn into: the WebGPU chain's scene pass
  (`PassNode.compileAsync`), or the WebGL composer's linear target.
- Frustum culling is lifted for the compile's scene walk. `compileAsync` only queues what the
  camera would draw, and at mount the camera is not aimed yet: without this it compiled the sky
  and nothing else.
- The render owners no longer draw one frame straight to the canvas while the post chain is still
  being built. That frame compiled every shader for a target never used again, and the chain then
  compiled them all a second time. This was the larger half of the stall.
- A tier change rebuilds the WebGPU chain; its pipelines are now compiled the same way before the
  new chain is used.

What is left:

- The shadow pass. three's `ShadowNode` skips shadow maps during a precompile, so the first drawn
  frame still builds them: most of the 650 to 850 ms on WebGPU at 4x.
- The React mount of the scene (about 650 ms at 4x), which is not shader work.
- On WebGL most of the remaining gap is GL calls, not JavaScript (CPU profile).
- Time to the first drawn frame is about the same as before; the page is responsive during it.
- The software tier (SwiftShader) compiles on the CPU and still stalls about 3 s; the spec records
  it and gates only `PW_GL=metal`.
