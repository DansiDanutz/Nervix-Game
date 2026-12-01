/**
 * M1 (T3): POST /session may not pick its user id from the body outside a
 * test run. Outside the public demo a body userId is refused with 400 and no
 * user row is written; the public demo keeps its guest behaviour.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { createSessionRoutes } from "../src/routes/session.mjs";
import { createContext } from "../src/routes/context.mjs";

function recordingStore() {
  const ensured = [];
  return { ensured, ensureUser: async (id, name) => ensured.push([id, name]) };
}

const routesFor = (store, extra = {}) => createSessionRoutes({ db: { store }, ...extra });
const params = () => ({ req: { socket: { remoteAddress: "127.0.0.1" }, headers: {} } });

test("outside test, a body userId is refused with a 400-class error and no ensureUser", async () => {
  const store = recordingStore();
  const routes = routesFor(store);
  await assert.rejects(routes["POST /session"]({ userId: "usr_openplayers", displayName: "Hijack" }, params()), (error) => {
    assert.equal(error.name, "user_id_not_allowed");
    assert.ok(!(error instanceof TypeError));
    return true;
  });
  assert.deepEqual(store.ensured, []);
});

test("outside test, a session without a userId gets a fresh demo id and writes no user row (L2)", async () => {
  for (const testMode of [false, true]) {
    const store = recordingStore();
    const out = await routesFor(store, { testMode })["POST /session"]({ displayName: "Wanderer" }, params());
    assert.match(out.userId, /^demo_[a-z0-9]+$/);
    assert.equal(out.displayName, "Wanderer");
    assert.deepEqual(store.ensured, [], `testMode=${testMode}`);
  }
});

test("in a test run (ctx.testMode) the body userId is still honoured", async () => {
  const store = recordingStore();
  const out = await routesFor(store, { testMode: true })["POST /session"]({ userId: "demo_x" }, params());
  assert.equal(out.userId, "demo_x");
  assert.deepEqual(store.ensured, [["demo_x", "Traveler"]]);
});

test("the public demo keeps ignoring the body userId (guest, no row)", async () => {
  const store = { ...recordingStore(), getSession: async () => null };
  const out = await routesFor(store, { publicDemo: true, clock: { now: () => 0 } })["POST /session"]({ userId: "usr_openplayers" }, params());
  assert.match(out.userId, /^guest_[0-9a-f]{12}$/);
  assert.deepEqual(store.ensured, []);
});

test("the route context is in test mode only when NODE_ENV=test", () => {
  assert.equal(createContext({ env: { NODE_ENV: "test" } }).testMode, true);
  assert.equal(createContext({ env: { NODE_ENV: "production" } }).testMode, false);
  assert.equal(createContext({ env: {} }).testMode, false);
});
