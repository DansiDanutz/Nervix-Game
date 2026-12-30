// Run from app/: node --test src/scene/salonDetailsModel.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  CARD,
  CHIPS,
  COMMUNITY_CARDS,
  CREST,
  FELT,
  SIGN,
  chipStacks,
  communityCards,
  dealerButton,
  signText,
} from "./salonDetailsModel.ts";
import { SEAT_SOURCE } from "../world/seats.ts";
import { TABLE_LAMP } from "./salonDressing.ts";

const tables = SEAT_SOURCE.tables.map((t) => ({ id: t.id, x: t.center[0], z: t.center[1], seatAnglesDeg: t.seat_angles_deg }));
const fromCentre = (p: { x: number; z: number }, t: { x: number; z: number }) => Math.hypot(p.x - t.x, p.z - t.z);

test("the felt matches the lamp layout's copy of it", () => {
  assert.equal(FELT.radius, TABLE_LAMP.feltRadius);
  assert.equal(FELT.topY, TABLE_LAMP.feltTopY);
});

test("the sign shows the house's name, tidied, and a plain name when there is none", () => {
  assert.equal(signText(null), "Merchant House", "no merchant name is written in the app");
  assert.equal(signText("   "), SIGN.fallback);
  assert.equal(signText("  The   Lucky\nSpade "), "The Lucky Spade");
  const long = signText("A".repeat(80));
  assert.equal(long.length, SIGN.maxChars);
  assert.ok(long.endsWith("…"));
});

test("the crest hangs above the sign on the same wall, clear of the door and under the alcove arch", () => {
  assert.equal(CREST.z, SIGN.z);
  assert.ok(CREST.y - CREST.height / 2 > SIGN.y + SIGN.height / 2 + 0.2, "a gap between sign and crest");
  assert.ok(CREST.y + CREST.height / 2 < CREST.archTopY, "below the alcove arch's apex");
  assert.ok(CREST.x > SIGN.x, "on the wall behind the sign board's face");
});

test("five community cards lie in a row in the middle of each felt, above the felt", () => {
  for (const t of tables) {
    const cards = communityCards(t);
    assert.equal(cards.length, COMMUNITY_CARDS.length);
    for (const c of cards) {
      assert.ok(fromCentre(c, t) + CARD.height / 2 < FELT.radius * 0.4, "cards stay in the middle");
      assert.ok(c.y > FELT.topY);
    }
    const xs = cards.map((c) => c.x);
    assert.deepEqual([...xs].sort((a, b) => a - b), xs, "left to right");
    assert.ok(xs[1] - xs[0] > CARD.width, "cards do not overlap");
  }
});

test("every seat has a chip stack in front of it, on the felt, and stacks rest on the felt", () => {
  for (const t of tables) {
    const chips = chipStacks(t);
    const seats = new Set(chips.map((c) => c.seat));
    assert.equal(seats.size, t.seatAnglesDeg.length);
    for (const c of chips) {
      assert.ok(fromCentre(c, t) + CHIPS.radius < FELT.radius, "inside the felt");
      assert.ok(fromCentre(c, t) > FELT.radius * 0.5, "clear of the cards");
      assert.ok(c.y - CHIPS.thickness / 2 >= FELT.topY - 1e-9, "on or above the felt");
      assert.ok(CHIPS.colours.includes(c.colour));
    }
    assert.ok(chips.length <= t.seatAnglesDeg.length * CHIPS.maxPerSeat);
  }
});

test("stacks are fixed: the same chips on every visit", () => {
  assert.deepEqual(chipStacks(tables[0]), chipStacks(tables[0]));
  assert.notDeepEqual(chipStacks(tables[0]).map((c) => c.y), chipStacks(tables[1]).map((c) => c.y).slice(0, chipStacks(tables[0]).length));
});

test("the dealer button sits on the felt in front of one seat", () => {
  for (const t of tables) {
    const b = dealerButton(t);
    assert.ok(fromCentre(b, t) < FELT.radius - CHIPS.radius);
    assert.ok(b.y > FELT.topY);
    const nearestStack = Math.min(...chipStacks(t).map((c) => Math.hypot(c.x - b.x, c.z - b.z)));
    assert.ok(nearestStack > CHIPS.radius * 2, "not on top of a chip stack");
  }
});
