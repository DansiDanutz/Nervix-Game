# AV2 hero pipeline

Turns a Hyper3D Rodin rigged GLB (generated from a Nervix reference sheet) into a web hero for
`app/public/kits/av2/`. The Rodin sources are not in git (10-14 MB each); the outputs are.

1. `blender -b --factory-startup -P blender/scripts/av2_optimize.py -- <rodin.glb> <stage1.glb> 14000`
   drops stray nodes (the `Icosphere`), decimates to ~14k triangles while protecting the head and
   hands (vertex group from their skin weights), keeps 4 skin influences per vertex, resizes the
   textures to 1024 and writes them as WebP, renames the actions to idle / idle_happy / walk / run.
   The scene runs at 30 fps so the clips keep their exact loop ends.
2. `node scripts/av2/finish.mjs <stage1.glb> <hero.glb> 1.8` (needs `@gltf-transform/core`,
   `extensions` and `functions` 4.2.1 installed outside the repo) trims the jog to one cycle in step
   with the walk, measures each clip's ground speed from the root travel, strips that travel and centres the Hips x/z on the rest pose (the
   clips play in place; bob and sway stay), scales the figure to 1.8 m standing on y = 0 and applies
   KHR_mesh_quantization (decoded by three's GLTFLoader without a decoder). It prints the clip
   speeds that go into `manifest.json` (`clips[].speed_mps`).

   The Rodin "run" is a jog (about 1.9 m/s, 0.833 s), which at the game's run speed (7.14 m/s) played
   at about 3.6x. `finish.mjs` therefore rebuilds it as a real run with `runSynth.mjs` (`RUN_DESIGN`):
   a 1.0667 s (32 frame) cycle at 3.75 m/s, 4.0 m per cycle (about 1.05 cycles/s at CT1's walking 4.2 m/s; the game caps it at 1.7 cycles/s, `heroGait(walk, run, runDurationS)`, so at 7.14 m/s a planted foot slides about 0.35 m/s), each foot planted flat for 16 % of the
   cycle and moving backward at exactly the clip speed, a Hermite swing arc, 55 % flight, Hips bob
   and forward lean, legs solved by 2-bone IK (reach capped below full extension), and the jog's upper
   body phase-matched to the new foot contacts with 1.5x arm swing. The clip is phase-shifted so the left
   foot leads at the same cycle fraction as in the walk (both clips run from one shared gait phase, so
   a half-cycle offset would blend opposite legs). The manifest run speed is measured from the baked
   keys (least-squares ankle slope through each stance), not copied from the design constant. The
   walk is untouched. `node --test scripts/av2/runSynth.test.mjs` checks the synthesis on a synthetic rig.
   `RUN_DUMP=1 node scripts/av2/finish.mjs ...` prints one `FRAME` JSON line per run frame (Hips and
   ankle positions, reach) to check the arc, flight and reach.

3. Faces: `python blender/scripts/av2_face.py <hero id> <body.glb> <out.glb>`, then `node scripts/av2/packFace.mjs <out.glb> <hero.glb>`.
   Replaces the painted face with a modelled one from the owner's portrait (`assets/references/faces`): 3D eyes,
   eyelids, lips and the shape keys `blink`, `blinkMid` and `smile`, played by `app/src/world3d/faceLife.ts`.
   Landmarks are in `blender/scripts/av2_face_spec.py`. `<body.glb>` is the hero before it had a modelled face
   (`git show 34159a1:app/public/kits/av2/<id>.glb`). It adds about 4.5k triangles and one draw call per near hero;
   the rig, the clips and the far K1 stand-ins are unchanged.

Never touches `blender/scenes/nervix_city_district_01.blend`.
