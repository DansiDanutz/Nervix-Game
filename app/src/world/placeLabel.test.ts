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

test("on touch the hint names no key and no mouse", () => {
  const door = { label: "Test Builder" } as never;
  for (const place of [{ kind: "plaza" }, { kind: "venue", id: "openpoker" }, { kind: "house", door }] as const) {
    const text = placeLabel(place as Parameters<typeof placeLabel>[0], { mouseSteer: true, touch: true });
    assert.doesNotMatch(text, /WASD|mouse|Shift|Q\/R|Esc|\bE\b/, text);
    assert.ok(text.length <= 48, `${text} fits one line`);
  }
});
