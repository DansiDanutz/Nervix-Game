import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ROAMING,
  transition,
  locksInput,
  pausesWorld,
  overlayOf,
  seatOf,
  type TableState,
  type TableEvent,
} from "./tableSession.ts";

const launching: TableState = { kind: "seated", seatId: "t2_s270", phase: "launching" };
const blocked: TableState = { kind: "seated", seatId: "t2_s270", phase: "blocked" };
const playing: TableState = { kind: "playing", seatId: "t2_s270" };
const returningClosed: TableState = { kind: "returning", seatId: "t2_s270", reason: "appClosed" };

test("ROAMING is frozen and not yet returned", () => {
  assert.deepEqual(ROAMING, { kind: "roaming", returned: false });
  assert.ok(Object.isFrozen(ROAMING));
});

test("sitting from roaming starts launching at that seat", () => {
  const next = transition(ROAMING, { type: "sit", seatId: "t1_s30" });
  assert.deepEqual(next, { kind: "seated", seatId: "t1_s30", phase: "launching" });
  assert.ok(Object.isFrozen(next));
});

test("launching becomes playing once the app window opens", () => {
  assert.deepEqual(transition(launching, { type: "appOpened" }), playing);
});

test("launching becomes blocked on a blocked popup or a launch timeout", () => {
  assert.deepEqual(transition(launching, { type: "popupBlocked" }), blocked);
  assert.deepEqual(transition(launching, { type: "timeout" }), blocked);
});

test("blocked becomes playing when the player opens the app by hand", () => {
  assert.deepEqual(transition(blocked, { type: "appOpened" }), playing);
});

test("leaving the table while seated or playing starts the return", () => {
  const leave: TableEvent = { type: "leaveTable" };
  const expected = { kind: "returning", seatId: "t2_s270", reason: "leaveTable" };
  assert.deepEqual(transition(launching, leave), expected);
  assert.deepEqual(transition(blocked, leave), expected);
  assert.deepEqual(transition(playing, leave), expected);
});

test("closing the app while playing returns the player to the street", () => {
  assert.deepEqual(transition(playing, { type: "appClosed" }), returningClosed);
});

test("the return fade ends in roaming, marked as returned", () => {
  const next = transition(returningClosed, { type: "timeout" });
  assert.deepEqual(next, { kind: "roaming", returned: true });
  assert.ok(Object.isFrozen(next));
});

test("events that do not apply keep the same state reference", () => {
  const ignored: ReadonlyArray<[TableState, TableEvent]> = [
    [ROAMING, { type: "appOpened" }],
    [ROAMING, { type: "appClosed" }],
    [ROAMING, { type: "leaveTable" }],
    [ROAMING, { type: "timeout" }],
    [launching, { type: "sit", seatId: "t1_s30" }],
    [launching, { type: "appClosed" }],
    [blocked, { type: "timeout" }],
    [blocked, { type: "popupBlocked" }],
    [playing, { type: "sit", seatId: "t1_s30" }],
    [playing, { type: "timeout" }],
    [returningClosed, { type: "leaveTable" }],
    [returningClosed, { type: "appClosed" }],
  ];
  for (const [state, event] of ignored) assert.equal(transition(state, event), state, `${state.kind} + ${event.type}`);
});

test("input is locked while seated, playing or returning", () => {
  assert.equal(locksInput(ROAMING), false);
  assert.equal(locksInput(launching), true);
  assert.equal(locksInput(blocked), true);
  assert.equal(locksInput(playing), true);
  assert.equal(locksInput(returningClosed), true);
});

test("the world pauses only while the app is open", () => {
  assert.equal(pausesWorld(ROAMING), false);
  assert.equal(pausesWorld(launching), false);
  assert.equal(pausesWorld(playing), true);
  assert.equal(pausesWorld(returningClosed), false);
});

test("overlayOf names the overlay for each state", () => {
  assert.equal(overlayOf(ROAMING), "none");
  assert.equal(overlayOf(launching), "launching");
  assert.equal(overlayOf(blocked), "blocked");
  assert.equal(overlayOf(playing), "playing");
  assert.equal(overlayOf(returningClosed), "fade");
});

test("seatOf gives the seat while at the table and null when roaming", () => {
  assert.equal(seatOf(ROAMING), null);
  assert.equal(seatOf(launching), "t2_s270");
  assert.equal(seatOf(playing), "t2_s270");
  assert.equal(seatOf(returningClosed), "t2_s270");
});

test("the return fade is skipped under reduced motion; the launch watchdog is a few seconds", async () => {
  const { LAUNCH_TIMEOUT_MS, RETURN_FADE_MS, returnFadeMs } = await import("./tableSession.ts");
  assert.ok(RETURN_FADE_MS > 0 && RETURN_FADE_MS <= 1000);
  assert.equal(returnFadeMs(false), RETURN_FADE_MS);
  assert.equal(returnFadeMs(true), 0);
  assert.ok(LAUNCH_TIMEOUT_MS >= 2000 && LAUNCH_TIMEOUT_MS <= 10000);
});
