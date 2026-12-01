import { test } from "node:test";
import assert from "node:assert/strict";
import { RETURN_ANNOUNCEMENT, SEAT_PROMPT, tableAnnouncement } from "./tableAnnounce.ts";
import { ROAMING, type TableState } from "./tableSession.ts";

test("the seat prompt and the return line are fixed strings", () => {
  assert.equal(SEAT_PROMPT, "Take a seat");
  assert.equal(RETURN_ANNOUNCEMENT, "Back on the street outside the OpenPlayers Casino");
});

test("sitting announces that OpenPlayers is opening; a blocked window says how to continue", () => {
  const launching: TableState = { kind: "seated", seatId: "t1_s30", phase: "launching" };
  const blocked: TableState = { kind: "seated", seatId: "t1_s30", phase: "blocked" };
  assert.match(tableAnnouncement(launching) ?? "", /Seated at the poker table/);
  assert.match(tableAnnouncement(blocked) ?? "", /Open OpenPlayers/);
});

test("playing tells the player that closing the app brings them back", () => {
  assert.match(tableAnnouncement({ kind: "playing", seatId: "t1_s30" }) ?? "", /close the app to return/);
});

test("the return is announced once back on the street, and nothing on a plain roam or mid-fade", () => {
  assert.equal(tableAnnouncement({ kind: "roaming", returned: true }), RETURN_ANNOUNCEMENT);
  assert.equal(tableAnnouncement(ROAMING), null);
  assert.equal(tableAnnouncement({ kind: "returning", seatId: "t1_s30", reason: "appClosed" }), null);
});
