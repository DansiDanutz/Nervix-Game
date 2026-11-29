# Presence hero bodies: other players see A13/A15

`remote-hero.png`: player B's view, with player A next to B on the plaza after A saved `a13_merchant`.
A is drawn as the A13 hero (`hero_avatar_a13_merchant` inside `crowd_near_<id>`) with no reload.
Source: `app/e2e/presence-hero-body.spec.ts`.

`after-A01-camera.png`: the A01 camera after this change. It matches `../av2/after-A01-camera.png`.

## FPS and draw calls, 100 bots (crowd.spec, PW_GL=metal, Mac Studio)

| | desktop fps | crowd calls | crowd shadow calls | frame calls |
|---|---|---|---|---|
| AV2 before | 60.3 | 162 | 59 | 1690 |
| AV2 after | 60.3 | 162 | 59 | 1675 |
| presence hero (this) | 60.4 | 164 | 60 | 1682 |

Mobile emulation: 60.2 fps, 164 crowd calls, 61 shadow calls, 1503 frame calls.
The figure is vsync-capped. The crowd bots all use K1, so a bot crowd costs about the same.
A hero body costs only the players near you who saved one.
Raw records are in `fps-after.jsonl`.

Full GPU E2E: 110 passed, 3 skipped. App: 1007/1007 unit tests. Server: 1041/1041.
