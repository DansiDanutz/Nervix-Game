import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BLOCKED_ANNOUNCEMENT,
  OPEN_TABLE_APP,
  PLAYING_ANNOUNCEMENT,
  SEAT_PROMPT,
  UNAVAILABLE_ANNOUNCEMENT,
  returnAnnouncement,
  tableAnnouncement,
} from "./tableAnnounce.ts";
import { ROAMING, type TableState } from "./tableSession.ts";
import { VENUE_LABEL } from "./place.ts";

test("the seat prompt is fixed and the return line names the venue from VENUE_LABEL", () => {
  assert.equal(SEAT_PROMPT, "Take a seat");
  assert.equal(returnAnnouncement(VENUE_LABEL), `Back on the street outside the ${VENUE_LABEL}`);
  assert.equal(returnAnnouncement("Test Venue"), "Back on the street outside the Test Venue");
  assert.equal(OPEN_TABLE_APP, "Open the table app");
});

test("playing says the player is seated and that closing the app brings them back", () => {
  const text = tableAnnouncement({ kind: "playing", seatId: "t1_s30" }, VENUE_LABEL);
  assert.equal(text, PLAYING_ANNOUNCEMENT);
  assert.match(text ?? "", /Seated at the poker table/);
  assert.match(text ?? "", /close the app to return/);
});

test("a blocked window says how to continue; an unavailable app points to Leave table", () => {
  const blocked: TableState = { kind: "seated", seatId: "t1_s30", phase: "blocked", attempts: 2, reason: null };
  const unavailable: TableState = { kind: "seated", seatId: "t1_s30", phase: "unavailable", attempts: 0, reason: "x" };
  assert.equal(tableAnnouncement(blocked, VENUE_LABEL), BLOCKED_ANNOUNCEMENT);
  assert.match(BLOCKED_ANNOUNCEMENT, /Open the table app/);
  assert.equal(tableAnnouncement(unavailable, VENUE_LABEL), UNAVAILABLE_ANNOUNCEMENT);
  assert.match(UNAVAILABLE_ANNOUNCEMENT, /Leave table/);
  assert.doesNotMatch(UNAVAILABLE_ANNOUNCEMENT, /Open the table app/);
});

test("the return is announced once back on the street, and nothing on a plain roam or mid-fade", () => {
  assert.equal(tableAnnouncement({ kind: "roaming", returned: true }, VENUE_LABEL), returnAnnouncement(VENUE_LABEL));
  assert.equal(tableAnnouncement(ROAMING, VENUE_LABEL), null);
  assert.equal(tableAnnouncement({ kind: "returning", seatId: "t1_s30", reason: "appClosed" }, VENUE_LABEL), null);
});
