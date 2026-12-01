// Run from app/: node --test src/world/placeLabel.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { placeLabel } from "./placeLabel.ts";

test("the plaza controls hint mentions mouse steering only while it is on", () => {
  assert.match(placeLabel({ kind: "plaza" }, { mouseSteer: true }), /WASD to walk · mouse steers/);
  assert.doesNotMatch(placeLabel({ kind: "plaza" }, { mouseSteer: false }), /mouse steers/);
  assert.match(placeLabel({ kind: "plaza" }, { mouseSteer: false }), /drag to look · Q\/R turn/);
});

test("the casino salon hint tells the player they can take a seat at a poker table", () => {
  const text = placeLabel({ kind: "venue", id: "openpoker" }, { mouseSteer: false });
  assert.match(text, /^OpenPlayers Casino salon · /);
  assert.match(text, /take a seat at a poker table to play/);
  assert.match(text, /Esc returns to the plaza$/);
});
