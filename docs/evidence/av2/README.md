# AV2 hero bodies: evidence

3D models generated with Hyper3D Rodin from Nervix reference art (A13 merchant, A15 traveler;
`assets/references/A13-merchant.png`, `A15-traveler.png`). No Poly Haven asset is used.
Pipeline: `scripts/av2/README.md`. Credits: `ASSET_CREDITS.md`.

## Sizes

| Hero | Source (Rodin rigged GLB) | Shipped (`app/public/kits/av2/`) |
|---|---|---|
| A13 merchant | 12,339,700 B, 38,839 tris (+80-tri stray Icosphere), 2048 PNG | 794,228 B, 14,000 tris, 1024 WebP, quantized |
| A15 traveler | 13,649,808 B, 37,696 tris, 2048 PNG | 815,412 B, 13,999 tris, 1024 WebP, quantized |

52-bone skeleton and 4-influence skin weights kept; actions renamed idle / idle_happy / walk / run.
Root travel stripped (clips play in place); measured clip speeds: A13 walk 1.778 m/s, jog 1.990 m/s;
A15 walk 1.652 m/s, jog 1.849 m/s. The jog was trimmed to one 0.833 s cycle in step with the walk.

Real run (replaces the jog, `scripts/av2/runSynth.mjs`): both heroes' "run" is now a synthesized 1.0667 s
cycle at 3.75 m/s (4.0 m per cycle), so at CT1's walking 4.2 m/s it plays at 1.05 cycles/s and at the 7.14 m/s
run speed the cadence is capped at 1.7 cycles/s (about 5 % foot slide) instead of 3.6x speed.
Measured on the shipped GLBs: least-slide stride speed 3.775 m/s for both; planted slide at 3.75 m/s
A13 p10 0.010 / median 0.044 m/s, A15 p10 0.008 / median 0.050 m/s. From the per-frame dump: flight
(both soles above 2 cm) 57 % / 55 % of the cycle, lowest sole point -5 mm / -7 mm, Hips height range
0.915-0.985 m / 0.833-0.903 m, max leg reach 0.986 / 0.993 of full extension, knee flexion 63-69 deg in
mid-stance and up to 128-138 deg in recovery. Walk unchanged. Review fix: the run clip is phase-shifted to the walk (left foot leads at phase 0.292 walk
vs 0.275 run, was 0.292 vs 0.800), planted slide at CT1 running 7.14 m/s median 0.34 / 0.35 m/s.
GLBs: A13 and A15 sizes in `manifest.json`.
The run checks: speed at least 3.4 m/s, stride within 0.1 m/s, planted slide p10 < 0.15 and median
< 0.25 m/s (`av2Gait.test.ts`); cadence at run speed at most 1.7 cycles/s and a continuous walk-to-run
blend (`locomotion.test.ts`), plus walk/run phase match and cadence at CT1 walking 4.2 m/s (>= 1.0 cycles/s). Checked in the browser by the full GPU E2E (110 passed, 3 skipped): `hero-body.spec.ts`
holds `w` and sees clip "run". Frames: `before-run*.png` (old jog) and `after-player-walk*.png` (new run).
Crowd fps with 100 bots after the change: 59.9 desktop, 60.3 mobile (vsync cap 60). The A01 camera view does
not show the hero, so its score is unchanged (0.247 before, 0.245 after, run-to-run noise).

Checked on the shipped GLBs by `app/src/world3d/av2Gait.test.ts`: every manifest clip is present once at
its stated length, every clip's Hips x/z stays within 5 cm (mean) of the rest pose, every leg bone swings
in walk and run, each manifest speed is within 0.1 m/s of the speed at which the planted foot slides
least, and walk at its manifest speed slides under 0.1 m/s (p10) / 0.15 m/s (median).

Review fixes (after the first build): the trimmed jog kept the ~1.6 m Hips travel it had at the cut
point, so the body was drawn that far from the player while running; and `rebake()` rewrote the
samplers' shared time accessor in place, so every run channel after the Hips translation was sampled
past its end and the run legs were frozen. Both fixed in `scripts/av2/finish.mjs`; the GLBs were
regenerated (A13 842,336 B to 794,228 B, A15 863,728 B to 815,412 B).

## FPS and draw calls, 100 bots (crowd.spec, PW_GL=metal, Mac Studio)

| | desktop fps | crowd calls | crowd shadow calls | frame calls |
|---|---|---|---|---|
| before (origin/main 4359994) | 60.3 | 162 | 59 | 1690 |
| after (feat/av2-rodin-heroes) | 60.3 | 162 | 59 | 1675 |

Raw records: `fps-before.jsonl`, `fps-after.jsonl` (desktop and mobile). The figure is vsync-capped at
60 Hz in both runs, so it shows no regression rather than headroom. The crowd stays K1; caps unchanged.

## Frames

- `before-A01-camera.png` / `after-A01-camera.png`: the judged A01 camera, unchanged (no hero in that view).
- `before-player-walk.png` (K1) / `after-player-walk.png`, `after-player-walk-closeup.png`: the player in the A13 body, jogging.
- `after-player-idle*.png`: the A13 player standing.
- `before-npc.png` (K1) / `after-npc.png`: the Test Builder merchant NPC as a hero behind the counter.
- `trial-rodin-fountain-A01-camera.png`: the Rodin fountain trial (not shipped, see below).

## Fountain: not swapped

The Rodin A02 fountain (35.8k tris, 1.88 m across, 1.15 m tall) was tried as the centrepiece at the
current fountain's height (2.46 m) in place of the baked tiers, spout, urns and trims. Its proportions
do not fit the baked octagonal basin (at the basin's width it would stand ~5 m tall and hide the square
behind it; at the current height it sits low and loses the tiered jets), it lacks the bake's lighting, and
the A01 frame read worse, although the A01 score stayed above its floors (webgl 0.2442, webgpu 0.2359).
Reverted; the baked fountain and fountainWater.ts are unchanged.
