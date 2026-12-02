# Planter plants (Poly Haven, CC0)

Real plant models for the arrival square planters and olive crowns (HANDOFF item 4).

| Kind | Poly Haven asset | Authors | Variants |
|---|---|---|---|
| olive | Shrub 04 (`shrub_04`) | Rico Cilliers | `ph_olive_a` |
| periwinkle | Periwinkle Plant (`periwinkle_plant`) | Amal Kumar | `ph_periwinkle_a`..`f` |
| gazania | Flower Gazania (`flower_gazania`) | James Ray Cock (model), Jenelle van Heerden (photos) | `ph_gazania_a`..`h` |

All three are CC0 (public domain) from polyhaven.com, taken at 1k texture size, decimated and
renamed in this repo. `planters.lock.json` records the source URLs and md5s, the shipped file
hashes and the triangle count of every variant; `blender/tests/test_arrival_planters.py` checks them.

`blender/scripts/arrival_planter_spec.py` says where the plants go; `arrival_planters.py` imports
them at build time and places linked duplicates (`ph_<prop>_<NNN>`).
