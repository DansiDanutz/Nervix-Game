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
   a 1.2 s cycle at 3.75 m/s (cadence 1.59 cycles/s at 7.14 m/s), each foot planted flat for 16 % of the
   cycle and moving backward at exactly the clip speed, a Hermite swing arc, 55 % flight, Hips bob
   and forward lean, legs solved by 2-bone IK (reach capped below full extension), and the jog's upper
   body phase-matched to the new foot contacts with 1.5x arm swing. The walk is untouched.
   `RUN_DUMP=1 node scripts/av2/finish.mjs ...` prints one `FRAME` JSON line per run frame (Hips and
   ankle positions, reach) to check the arc, flight and reach.

Never touches `blender/scenes/nervix_city_district_01.blend`.
