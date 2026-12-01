import { test } from "node:test";
import assert from "node:assert/strict";
import { DOOR_ACTION_LABEL, SEAT_ACTION_LABEL, actionLabelOf, activationOf, sitDown } from "./seatActivation.ts";
import type { Seat } from "./seats.ts";
import type { Target } from "./targets.ts";

const seat: Seat = { id: "t1_s30", tableId: "t1", x: 3.5, z: -7.25, yaw: 0.5 };
const seatTarget: Target = { kind: "seat", seat, label: "Poker table" };
const venue: Target = { kind: "venue", label: "Casino" };

test("a seat sits, any other target is a door, and nothing is on offer while seated", () => {
  assert.equal(activationOf(seatTarget, false), "sit");
  assert.equal(activationOf(venue, false), "go");
  assert.equal(activationOf({ kind: "exit", label: "Street" }, false), "go");
  assert.equal(activationOf(null, false), "none");
  assert.equal(activationOf(seatTarget, true), "none");
  assert.equal(activationOf(venue, true), "none");
});

test("the touch action button says what E does at a seat or a door", () => {
  assert.equal(actionLabelOf(seatTarget), SEAT_ACTION_LABEL);
  assert.equal(SEAT_ACTION_LABEL, "Take a seat");
  assert.equal(actionLabelOf(venue), DOOR_ACTION_LABEL);
  assert.equal(actionLabelOf(null), DOOR_ACTION_LABEL);
});

test("sitting opens the app first (inside the gesture), then moves the player and tells presence the seat", () => {
  const order: string[] = [];
  sitDown(seat, {
    sit: (s) => order.push(`sit ${s.id}`),
    teleport: (s) => order.push(`teleport ${s.id}`),
    sendMove: (x, z) => order.push(`move ${x},${z}`),
  });
  assert.deepEqual(order, ["sit t1_s30", "teleport t1_s30", "move 3.5,-7.25"]);
});
