// Run from app/: node --test src/scene/receptionDesk.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createAdmissionStore, receptionLine, seatAllowed, SEAT_REFUSAL, type DeskState } from "./receptionDesk.ts";

const admitted: DeskState = { kind: "answered", entry: { status: "admitted", chips: 5000, minimum: 1000, demo: true } };
const short: DeskState = { kind: "answered", entry: { status: "short", chips: 400, minimum: 1000, demo: true } };
const signIn: DeskState = { kind: "answered", entry: { status: "sign_in", chips: null, minimum: 1000, demo: true } };

test("the hostess says what the server answered, with the numbers it gave", () => {
  assert.match(receptionLine({ kind: "checking" }), /check your OpenPlayers chips/);
  assert.match(receptionLine(admitted), /5,000 demo chips/);
  assert.match(receptionLine(admitted), /tables are just past the stairs/);
  assert.match(receptionLine(short), /1,000 chips/);
  assert.match(receptionLine(short), /400/);
  assert.match(receptionLine(signIn), /sign in/i);
  assert.match(receptionLine({ kind: "unavailable" }), /can't reach/);
});

test("she never calls play chips money", () => {
  for (const state of [admitted, short, signIn, { kind: "checking" } as DeskState, { kind: "unavailable" } as DeskState]) {
    assert.doesNotMatch(receptionLine(state), /money|cash|deposit|\$|€|USD/i);
  }
});

test("only a server admission opens the tables; checking, refusal and errors keep them closed", () => {
  assert.equal(seatAllowed(admitted), true);
  for (const state of [short, signIn, { kind: "checking" }, { kind: "unavailable" }, { kind: "unchecked" }] as DeskState[]) {
    assert.equal(seatAllowed(state), false);
  }
  assert.match(SEAT_REFUSAL, /reception/);
});

test("the admission store starts unchecked, notifies listeners and can be reset on leaving", () => {
  const store = createAdmissionStore();
  assert.equal(store.get().kind, "unchecked");
  let heard = 0;
  const off = store.subscribe(() => { heard += 1; });
  store.set(admitted);
  assert.equal(store.get(), admitted);
  store.reset();
  assert.equal(store.get().kind, "unchecked");
  off();
  store.set(admitted);
  assert.equal(heard, 2);
});
