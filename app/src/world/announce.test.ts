import test from "node:test";
import assert from "node:assert/strict";
import type { Place } from "../scene/slice.ts";
import type { Target } from "./targets.ts";
import type { HouseDoor } from "../scene/HouseDoors.ts";
import {
  createAnnouncer,
  MARKET_SEAT_TARGET_ANNOUNCEMENT,
  MARKET_SEATED_ANNOUNCEMENT,
  MARKET_STOOD_ANNOUNCEMENT,
  nextAnnouncement,
  placeAnnouncement,
  targetAnnouncement,
  worldFocus,
} from "./announce.ts";

const door = { id: "bld_openplayers", label: "OpenPlayers", propertyId: "prop_openplayers" } as unknown as HouseDoor;
const PLAZA: Place = { kind: "plaza" };
const SALON: Place = { kind: "venue", id: "openpoker" };
const HOUSE: Place = { kind: "house", door, from: "openpoker" };
const VENUE_DOOR: Target = { kind: "venue", label: "OpenPlayers Casino" };
const HOUSE_DOOR: Target = { kind: "house", door, label: "OpenPlayers" };
const EXIT: Target = { kind: "exit", label: "Plaza" };

test("door targets read as the action they offer", () => {
  assert.equal(targetAnnouncement(VENUE_DOOR), "Enter OpenPlayers Casino");
  assert.equal(targetAnnouncement(HOUSE_DOOR), "Enter OpenPlayers");
  assert.equal(targetAnnouncement(EXIT), "Exit to Plaza");
  assert.equal(targetAnnouncement(null), null);
});

test("places read as where the player now is", () => {
  assert.equal(placeAnnouncement(PLAZA), "On the plaza");
  assert.equal(placeAnnouncement(SALON), "Inside the OpenPlayers Casino salon");
  assert.equal(placeAnnouncement(HOUSE), "Inside OpenPlayers");
});

test("nothing is announced on the first frame or when nothing changed", () => {
  const f = worldFocus(PLAZA, null);
  assert.equal(nextAnnouncement(null, f), null);
  assert.equal(nextAnnouncement(f, worldFocus(PLAZA, null)), null);
  assert.ok(Object.isFrozen(f));
});

test("reaching a door announces it; walking away is silent", () => {
  const away = worldFocus(PLAZA, null);
  const atDoor = worldFocus(PLAZA, VENUE_DOOR);
  assert.equal(nextAnnouncement(away, atDoor), "Enter OpenPlayers Casino");
  assert.equal(nextAnnouncement(atDoor, worldFocus(PLAZA, VENUE_DOOR)), null, "staying at the door repeats nothing");
  assert.equal(nextAnnouncement(atDoor, away), null);
});

test("a place change wins over the door that was in reach", () => {
  const atDoor = worldFocus(PLAZA, VENUE_DOOR);
  assert.equal(nextAnnouncement(atDoor, worldFocus(SALON, null)), "Inside the OpenPlayers Casino salon");
  assert.equal(nextAnnouncement(worldFocus(SALON, HOUSE_DOOR), worldFocus(HOUSE, EXIT)), "Inside OpenPlayers");
  assert.equal(nextAnnouncement(worldFocus(HOUSE, EXIT), worldFocus(PLAZA, VENUE_DOOR)), "On the plaza");
});

test("the announcer bumps a sequence so the same text is read again", () => {
  const a = createAnnouncer();
  assert.deepEqual(a.get(), { text: "", seq: 0 });
  let calls = 0;
  const off = a.subscribe(() => { calls += 1; });
  a.announce("Enter OpenPlayers Casino");
  const first = a.get();
  a.announce("Enter OpenPlayers Casino");
  assert.equal(a.get().text, "Enter OpenPlayers Casino");
  assert.equal(a.get().seq, first.seq + 1);
  assert.notEqual(a.get(), first, "a new frozen snapshot each time");
  assert.ok(Object.isFrozen(a.get()));
  a.announce("   ");
  assert.equal(calls, 2, "blank text is ignored");
  off();
  a.announce("On the plaza");
  assert.equal(calls, 2);
});

/* OpenPlayers seat flow: a free poker seat in reach. */
const SEAT = { id: "t2_s270", tableId: "hall_table_2", x: -4, z: 1.95, yaw: 0 };
const SEAT_TARGET: Target = { kind: "seat", seat: SEAT, label: "Poker table" };

test("a free poker seat in reach reads as taking a seat", () => {
  assert.equal(targetAnnouncement(SEAT_TARGET), "Take a seat at the poker table, E");
});

test("reaching a different seat announces again; the same seat stays quiet", () => {
  const other: Target = { kind: "seat", seat: { ...SEAT, id: "t2_s210" }, label: "Poker table" };
  const at = worldFocus(SALON, SEAT_TARGET);
  assert.equal(at.targetKey, "seat:t2_s270");
  assert.equal(nextAnnouncement(worldFocus(SALON, null), at), "Take a seat at the poker table, E");
  assert.equal(nextAnnouncement(at, worldFocus(SALON, SEAT_TARGET)), null);
  assert.equal(nextAnnouncement(at, worldFocus(SALON, other)), "Take a seat at the poker table, E");
});

/* The Market Corner on the square: its seats, and sitting and standing there. */
const MARKET_SEAT = { id: "market-seat-1", x: 30.62, z: 1.62, yaw: -0.409174 };
const MARKET_TARGET: Target = { kind: "market-seat", seat: MARKET_SEAT, label: "Market Corner" };

test("a Market Corner seat in reach reads as taking a seat there; the row of stools is read once", () => {
  assert.equal(targetAnnouncement(MARKET_TARGET), MARKET_SEAT_TARGET_ANNOUNCEMENT);
  assert.equal(MARKET_SEAT_TARGET_ANNOUNCEMENT, "Take a seat at the Market Corner, E");
  const at = worldFocus(PLAZA, MARKET_TARGET);
  assert.equal(at.targetKey, "market-seat");
  assert.equal(nextAnnouncement(worldFocus(PLAZA, null), at), MARKET_SEAT_TARGET_ANNOUNCEMENT);
  // Walking along the stools, the nearest one changes but the offer does not: nothing new is read.
  const next = worldFocus(PLAZA, { ...MARKET_TARGET, seat: { ...MARKET_SEAT, id: "market-seat-2" } });
  assert.equal(nextAnnouncement(at, next), null);
});

test("sitting says how to read the tips and how to stand; standing says so", () => {
  assert.equal(MARKET_SEATED_ANNOUNCEMENT, "Seated at the Market Corner, facing the screen. E reads the tips, Esc stands up.");
  assert.equal(MARKET_STOOD_ANNOUNCEMENT, "You stand up from the Market Corner.");
});
