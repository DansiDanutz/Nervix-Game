import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BLOCKED_ANNOUNCEMENT,
  PLAYING_ANNOUNCEMENT,
  RETURN_ANNOUNCEMENT,
  SEAT_PROMPT,
  UNAVAILABLE_ANNOUNCEMENT,
  tableAnnouncement,
} from "./tableAnnounce.ts";
import { ROAMING, type TableState } from "./tableSession.ts";

test("the seat prompt and the return line are fixed strings", () => {
  assert.equal(SEAT_PROMPT, "Take a seat");
  assert.equal(RETURN_ANNOUNCEMENT, "Back on the street outside the OpenPlayers Casino");
});

test("playing says the player is seated and that closing the app brings them back", () => {
  const text = tableAnnouncement({ kind: "playing", seatId: "t1_s30" });
  assert.equal(text, PLAYING_ANNOUNCEMENT);
  assert.match(text ?? "", /Seated at the poker table/);
  assert.match(text ?? "", /close the app to return/);
});

test("a blocked window says how to continue; an unavailable app points to Leave table", () => {
  const blocked: TableState = { kind: "seated", seatId: "t1_s30", phase: "blocked", attempts: 2, reason: null };
  const unavailable: TableState = { kind: "seated", seatId: "t1_s30", phase: "unavailable", attempts: 0, reason: "x" };
  assert.equal(tableAnnouncement(blocked), BLOCKED_ANNOUNCEMENT);
  assert.match(BLOCKED_ANNOUNCEMENT, /Open OpenPlayers/);
  assert.equal(tableAnnouncement(unavailable), UNAVAILABLE_ANNOUNCEMENT);
  assert.match(UNAVAILABLE_ANNOUNCEMENT, /Leave table/);
  assert.doesNotMatch(UNAVAILABLE_ANNOUNCEMENT, /Open OpenPlayers/);
});

test("the return is announced once back on the street, and nothing on a plain roam or mid-fade", () => {
  assert.equal(tableAnnouncement({ kind: "roaming", returned: true }), RETURN_ANNOUNCEMENT);
  assert.equal(tableAnnouncement(ROAMING), null);
  assert.equal(tableAnnouncement({ kind: "returning", seatId: "t1_s30", reason: "appClosed" }), null);
});
