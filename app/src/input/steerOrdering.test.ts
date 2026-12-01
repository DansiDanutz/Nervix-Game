// Run from app/: node --test src/input/steerOrdering.test.ts
// The controller's wiring of cursor aims into the drive clock: aims are replayed at their own time,
// gated by the drive in effect then, so the order of a cursor move and W-down decides whether it steers.
import test from "node:test";
import assert from "node:assert/strict";
import { driveClock, MAX_CATCH_UP_MS, type Drive } from "./movement.ts";
import { aimSteerAt, NO_STEER, steerAllowed, steerStep, type SteerState } from "./mouseSteer.ts";

const HALF_FOV = 0.75;
const idle: Drive = Object.freeze({ forward: 0, strafe: 0, turn: 0, run: false });
const forward: Drive = Object.freeze({ ...idle, forward: 1 });

const gate = (drive: Drive, aim: number | null) =>
  steerAllowed({ enabled: true, forward: drive.forward, aim, pointerLocked: false, panelsOpen: false });

/** One controller frame: steps the steering like PlayerController does; returns the new state and the turn. */
function frame(clock: ReturnType<typeof driveClock>, s: SteerState, end: number) {
  let state = s, turn = 0, stopped = false;
  clock.advance(end, (drive, dt) => {
    const r = steerStep(state, { allowed: gate(drive, state.prev), halfFov: HALF_FOV, sensitivity: 1, dt });
    state = r.state;
    turn += r.turn;
  }, () => { stopped = true; }, (edge, drive) => {
    state = aimSteerAt(state, edge.aim, edge.rebase, (aim) => gate(drive, aim));
  });
  return { state, turn, stopped };
}

/** A clock idling at `t0` with the steering reference already at the centre (the cursor was resting there). */
function rested(t0: number) {
  const clock = driveClock(idle, t0);
  clock.aim(t0, 0, false);
  return { clock, state: frame(clock, NO_STEER, t0).state };
}

test("a cursor move after W goes down steers toward it", () => {
  const { clock, state } = rested(1000);
  clock.change(1005, forward, false);
  clock.aim(1010, 0.5, false);
  const r = frame(clock, state, 1016);
  assert.ok(r.turn < 0, `turned right toward the cursor: ${r.turn}`);
  assert.ok(r.state.gap > 0, "the rest of the move is still pending");
});

test("a cursor move before W goes down never replays as a turn", () => {
  const { clock, state } = rested(1000);
  clock.aim(1005, 0.5, false);
  clock.change(1010, forward, false);
  const r = frame(clock, state, 1016);
  assert.equal(r.turn, 0);
  assert.equal(r.state.gap, 0);
  assert.equal(r.state.prev, 0.5, "the reference follows the cursor, so the next move counts from here");
  const later = frame(clock, r.state, 1100);
  assert.equal(later.turn, 0, "a standing aim does not steer once W is held");
});

test("both orderings hold when the edges fall in time skipped by the catch-up clamp", () => {
  const end = 2000 + MAX_CATCH_UP_MS + 500;
  const before = rested(2000);
  before.clock.aim(2010, 0.5, false);
  before.clock.change(2020, forward, false);
  const r1 = frame(before.clock, before.state, end);
  assert.equal(r1.turn, 0, "a move before W never steers, even when its time was not simulated");
  assert.equal(r1.state.gap, 0);

  const after = rested(2000);
  after.clock.change(2010, forward, false);
  after.clock.aim(2020, 0.5, false);
  const r2 = frame(after.clock, after.state, end);
  assert.ok(r2.turn < 0, `a move after W still steers: ${r2.turn}`);
});

test("a later move made while walking adds only its own heading change", () => {
  const { clock, state } = rested(1000);
  clock.aim(1005, 0.5, false);
  clock.change(1010, forward, false);
  clock.aim(1020, 0.6, false);
  const r = frame(clock, state, 1021);
  assert.ok(r.turn < 0);
  const all = frame(clock, r.state, 5000);
  const moved = rested(1000);
  moved.clock.change(1010, forward, false);
  moved.clock.aim(1020, 0.6, false);
  assert.ok(Math.abs(r.turn + all.turn) < Math.abs(frame(moved.clock, moved.state, 5000).turn),
    "the pre-W move from 0 to 0.5 is not part of the turn");
});

test("aims queued before a focus loss keep their reference but replay no motion", () => {
  const clock = driveClock(forward, 1000);
  let s = frame(clock, NO_STEER, 1000).state;
  clock.aim(1010, 0, false);
  clock.aim(1020, 0.5, false);
  clock.change(1030, idle, true);
  let moved = 0;
  let state = s, stopped = false;
  clock.advance(1040, (drive, dt) => {
    moved += drive.forward * dt;
    state = steerStep(state, { allowed: gate(drive, state.prev), halfFov: HALF_FOV, sensitivity: 1, dt }).state;
  }, () => { stopped = true; }, (edge, drive) => {
    state = aimSteerAt(state, edge.aim, edge.rebase, (aim) => gate(drive, aim));
  });
  s = state;
  assert.ok(stopped);
  assert.equal(moved, 0, "no walking replays up to the queued aims");
  assert.equal(s.prev, 0.5);
  assert.equal(s.gap, 0, "the idle drive after the cancel never steers");
});

test("an aim stamped after the frame's time waits for the next frame", () => {
  const { clock, state } = rested(1000);
  clock.change(1001, forward, false);
  clock.aim(1020, 0.5, false);
  const r = frame(clock, state, 1016);
  assert.equal(r.turn, 0);
  assert.equal(r.state.prev, 0);
  const next = frame(clock, r.state, 1033);
  assert.ok(next.turn < 0);
});
