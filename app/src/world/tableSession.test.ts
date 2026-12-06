import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ROAMING,
  RETURN_FADE_MS,
  returnFadeMs,
  transition,
  locksInput,
  pausesWorld,
  overlayOf,
  seatOf,
  unavailableReason,
  type TableState,
  type TableEvent,
} from "./tableSession.ts";

const SEAT = "t2_s270";
const blocked: TableState = { kind: "seated", seatId: SEAT, phase: "blocked", attempts: 1, reason: null };
const unavailable: TableState = { kind: "seated", seatId: SEAT, phase: "unavailable", attempts: 0, reason: "must use https" };
const playing: TableState = { kind: "playing", seatId: SEAT };
const returningClosed: TableState = { kind: "returning", seatId: SEAT, reason: "appClosed" };

test("ROAMING is frozen and not yet returned", () => {
  assert.deepEqual(ROAMING, { kind: "roaming", returned: false });
  assert.ok(Object.isFrozen(ROAMING));
});

test("a sit whose window opened goes straight to playing at that seat", () => {
  const next = transition(ROAMING, { type: "sit", seatId: "t1_s30", outcome: "opened" });
  assert.deepEqual(next, { kind: "playing", seatId: "t1_s30" });
  assert.ok(Object.isFrozen(next));
});

test("a sit whose window was blocked stays seated with the first attempt counted", () => {
  const next = transition(ROAMING, { type: "sit", seatId: SEAT, outcome: "blocked" });
  assert.deepEqual(next, blocked);
  assert.ok(Object.isFrozen(next));
});

test("a sit with a misconfigured app is unavailable with its reason, not blocked", () => {
  const next = transition(ROAMING, { type: "sit", seatId: SEAT, outcome: "unavailable", reason: "must use https" });
  assert.deepEqual(next, unavailable);
  assert.equal(overlayOf(next), "unavailable");
  assert.equal(unavailableReason(next), "must use https");
});

test("each blocked retry is a new state with one more attempt, so it is announced again", () => {
  const again = transition(blocked, { type: "relaunch", outcome: "blocked" });
  assert.deepEqual(again, { ...blocked, attempts: 2 });
  assert.notEqual(again, blocked);
  assert.deepEqual(transition(again, { type: "relaunch", outcome: "opened" }), playing);
});

test("an unavailable seat cannot be retried: only Leave table gets out", () => {
  assert.equal(transition(unavailable, { type: "relaunch", outcome: "opened" }), unavailable);
  assert.deepEqual(transition(unavailable, { type: "leaveTable" }), { kind: "returning", seatId: SEAT, reason: "leaveTable" });
});

test("a blocker closing the window just after it opened leaves the player seated and blocked", () => {
  assert.deepEqual(transition(playing, { type: "popupBlocked" }), blocked);
});

test("leaving the table while seated or playing starts the return", () => {
  const leave: TableEvent = { type: "leaveTable" };
  const expected = { kind: "returning", seatId: SEAT, reason: "leaveTable" };
  assert.deepEqual(transition(blocked, leave), expected);
  assert.deepEqual(transition(playing, leave), expected);
});

test("closing the app while playing starts the return to that seat", () => {
  assert.deepEqual(transition(playing, { type: "appClosed" }), returningClosed);
});

test("a refused seat drops back to roaming with no return", () => {
  assert.equal(transition(playing, { type: "reject" }), ROAMING);
  assert.equal(transition(blocked, { type: "reject" }), ROAMING);
});

test("the return fade ends in roaming, marked as returned", () => {
  const next = transition(returningClosed, { type: "timeout" });
  assert.deepEqual(next, { kind: "roaming", returned: true });
  assert.ok(Object.isFrozen(next));
});

test("events that do not apply keep the same state reference", () => {
  const ignored: ReadonlyArray<[TableState, TableEvent]> = [
    [ROAMING, { type: "relaunch", outcome: "opened" }],
    [ROAMING, { type: "popupBlocked" }],
    [ROAMING, { type: "appClosed" }],
    [ROAMING, { type: "leaveTable" }],
    [ROAMING, { type: "timeout" }],
    [blocked, { type: "sit", seatId: "t1_s30", outcome: "opened" }],
    [blocked, { type: "appClosed" }],
    [blocked, { type: "timeout" }],
    [blocked, { type: "popupBlocked" }],
    [playing, { type: "sit", seatId: "t1_s30", outcome: "opened" }],
    [playing, { type: "relaunch", outcome: "opened" }],
    [playing, { type: "timeout" }],
    [returningClosed, { type: "leaveTable" }],
    [returningClosed, { type: "appClosed" }],
    [returningClosed, { type: "relaunch", outcome: "opened" }],
    [returningClosed, { type: "reject" }],
    [ROAMING, { type: "reject" }],
  ];
  for (const [state, event] of ignored) assert.equal(transition(state, event), state, `${state.kind} + ${event.type}`);
});

test("input is locked while seated, playing or returning", () => {
  assert.equal(locksInput(ROAMING), false);
  assert.equal(locksInput(blocked), true);
  assert.equal(locksInput(unavailable), true);
  assert.equal(locksInput(playing), true);
  assert.equal(locksInput(returningClosed), true);
});

test("the world pauses only while the app is open", () => {
  assert.equal(pausesWorld(ROAMING), false);
  assert.equal(pausesWorld(blocked), false);
  assert.equal(pausesWorld(playing), true);
  assert.equal(pausesWorld(returningClosed), false);
});

test("overlayOf names the overlay for each state", () => {
  assert.equal(overlayOf(ROAMING), "none");
  assert.equal(overlayOf(blocked), "blocked");
  assert.equal(overlayOf(unavailable), "unavailable");
  assert.equal(overlayOf(playing), "playing");
  assert.equal(overlayOf(returningClosed), "fade");
});

test("seatOf gives the seat while at the table; unavailableReason only when unavailable", () => {
  assert.equal(seatOf(ROAMING), null);
  assert.equal(seatOf(blocked), SEAT);
  assert.equal(seatOf(playing), SEAT);
  assert.equal(seatOf(returningClosed), SEAT);
  assert.equal(unavailableReason(blocked), null);
  assert.equal(unavailableReason(playing), null);
});

test("the return fade is short and skipped under reduced motion", () => {
  assert.ok(RETURN_FADE_MS > 0 && RETURN_FADE_MS <= 1000);
  assert.equal(returnFadeMs(false), RETURN_FADE_MS);
  assert.equal(returnFadeMs(true), 0);
});
