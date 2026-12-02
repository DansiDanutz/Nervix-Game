import { test } from "node:test";
import assert from "node:assert/strict";
import { ROOM_FRAME } from "../world/interiorLayout.ts";
import {
  A07_PALETTE,
  AMPHORAE,
  BISTRO_TABLES,
  CEILING_BEAMS_Z,
  CLEAR_AISLE_HALF_X,
  RIGHT_ALCOVE,
  WALL_SCONCES,
  WINDOW_BAY,
} from "./interiorDressingModel.ts";

const HALF_W = ROOM_FRAME.width / 2;
const HALF_D = ROOM_FRAME.depth / 2;

test("every bistro table and amphora stays inside the room and outside the central K2 walking aisle", () => {
  for (const t of BISTRO_TABLES) {
    assert.ok(Math.abs(t.x) + 0.5 < HALF_W, `${t.id} inside room width`);
    assert.ok(Math.abs(t.z) + 0.5 < HALF_D, `${t.id} inside room depth`);
    assert.ok(Math.abs(t.x) - 0.55 >= CLEAR_AISLE_HALF_X, `${t.id} clears central K2 aisle`);
    assert.ok(t.chairAngles.length >= 2);
  }
  for (const a of AMPHORAE) {
    assert.ok(Math.abs(a.x) + 0.4 < HALF_W, `${a.id} inside room width`);
    assert.ok(Math.abs(a.z) + 0.4 < HALF_D, `${a.id} inside room depth`);
    assert.ok(Math.abs(a.x) - 0.45 >= CLEAR_AISLE_HALF_X, `${a.id} clears central K2 aisle`);
  }
});

test("left arched window bay, right alcove, wall sconces, and ceiling beams sit cleanly within ROOM_FRAME", () => {
  assert.ok(WINDOW_BAY.wallX > -HALF_W && WINDOW_BAY.wallX < -HALF_W + 0.3);
  assert.ok(WINDOW_BAY.archSpringY + WINDOW_BAY.archRadius < ROOM_FRAME.height);
  assert.ok(RIGHT_ALCOVE.wallX < HALF_W && RIGHT_ALCOVE.wallX > HALF_W - 0.3);
  assert.ok(RIGHT_ALCOVE.archSpringY + RIGHT_ALCOVE.archRadius < ROOM_FRAME.height);
  for (const s of WALL_SCONCES) {
    const [x, y, z] = s.position;
    assert.ok(Math.abs(x) <= HALF_W && y > 1.8 && y < ROOM_FRAME.height && Math.abs(z) <= HALF_D, s.id);
  }
  assert.ok(CEILING_BEAMS_Z.length >= 4);
  for (const z of CEILING_BEAMS_Z) {
    assert.ok(Math.abs(z) < HALF_D);
  }
  assert.ok(A07_PALETTE.tealFabric.startsWith("#") && A07_PALETTE.brass.startsWith("#"));
});
