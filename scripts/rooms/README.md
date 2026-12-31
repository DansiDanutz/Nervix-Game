# Baked rooms

A house can have its own room, modelled and lit in Blender, instead of the shared K2 room. First one: the
evidence library inside the Fake / Real house, after `assets/references/rooms/room-fake-real.png`.

1. Textures (only when the painting changes):
   `python blender/scripts/room_library_textures.py assets/references/rooms/room-fake-real.png <corner textures> assets/textures/library`.
   `<corner textures>` is `assets/textures/corner` from branch `feat/corner-cafe` (stone and plaster); `olive.png`, `bougainvillea.png`
   come from there too, and `view.jpg` is the middle of `assets/references/A12-hillside-v2.png`.
2. Look: `python blender/scripts/room_library.py assets/textures/library <build> --look look.png --eye=0,-4.2,1.75,0`.
3. Build: `python blender/scripts/room_library.py assets/textures/library <build> --samples 72`. Drops every face nobody can
   see, bakes the light to one 2048 picture and renders the small panorama that brass reflects.
4. Pack: `node scripts/rooms/pack.mjs <build> room_library app/public/kits/rooms library`.

`python` is Blender 4.2+ or a Python with the `bpy`, `numpy` and `opencv-python-headless` packages. The game side is
`app/src/world/bakedRooms.ts` (size, furniture boxes, assistant and product places) and `app/src/scene/BakedRoomScene.tsx`.
Moving furniture in the script means moving its box there. The merchant's name is drawn at runtime, never baked.
