/**
 * Poker seat holds and the return pose. Holds are in-process: one player per
 * seat, one seat per player, a stale hold can be taken. The stored pose is the
 * contract seat, never a coordinate from the request.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { createSeatHolds, returnPoseForSeat, returnView, seatById, seatCatalog, SeatError, SEAT_HOLD_MS } from "../src/casino-seats.mjs";
import { createCasinoRoutes, CASINO_SEAT_RATE } from "../src/routes/casino.mjs";

const T1 = "t1_s30";
const T2 = "t2_s270";

test("the catalog ids match the client seat ids", () => {
  const ids = seatCatalog().map((s) => s.id);
  assert.deepEqual(ids.filter((id) => id.startsWith("t1_")), ["t1_s30", "t1_s90", "t1_s150", "t1_s210", "t1_s330"]);
  assert.equal(seatById(T2)?.tableId, "hall_table_2");
  assert.equal(seatById("t9_s1"), null);
});

test("one player per seat, one seat per player, and a fresh claim refreshes the hold", () => {
  let t = 1_000;
  const holds = createSeatHolds(() => t);
  assert.equal(holds.claim("usr_a", T1), T1);
  assert.equal(holds.claim("usr_b", T1), null, "b cannot take a's fresh seat");
  assert.deepEqual(holds.list(), [T1]);
  assert.equal(holds.claim("usr_a", T2), T2, "a moves, and releases the first seat");
  assert.equal(holds.claim("usr_b", T1), T1);
  t += 1_000;
  assert.equal(holds.claim("usr_a", T2), T2, "a heartbeat keeps the seat");
  assert.equal(holds.claim("usr_b", T2), null);
});

test("a hold older than the window can be taken, and release frees it at once", () => {
  let t = 5_000;
  const holds = createSeatHolds(() => t);
  holds.claim("usr_a", T1);
  t += SEAT_HOLD_MS;
  assert.equal(holds.claim("usr_b", T1), T1);
  holds.release("usr_b");
  assert.deepEqual(holds.list(), []);
  assert.equal(holds.claim("usr_a", T1), T1);
});

test("returnPoseForSeat ignores any client position and refuses an unknown seat", () => {
  const pose = returnPoseForSeat(T1);
  assert.equal(pose.place, "openpoker");
  assert.equal(pose.seatId, T1);
  assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.z) && Number.isFinite(pose.yaw));
  const again = returnPoseForSeat(T1);
  assert.equal(again.x, pose.x);
  assert.throws(() => returnPoseForSeat("not_a_seat"), (e) => e instanceof SeatError && e.name === "invalid_return");
  assert.equal(returnView(null), null);
  assert.equal(returnView({ seatId: "gone" }), null);
  assert.equal(returnView(pose).x, pose.x);
});

const params = (token, ip = "10.1.0.1") => ({
  req: { headers: token ? { authorization: `Bearer ${token}` } : {}, socket: { remoteAddress: ip } },
});

function ctxWith(users, holds) {
  const points = new Map();
  return {
    clock: { now: () => 10_000 },
    seatHolds: holds,
    db: {
      store: {
        getSession: async (token) => users[token] ?? null,
        getReturnPoint: async (userId) => points.get(userId) ?? null,
        saveReturnPoint: async (userId, pose) => {
          const row = { ...pose, updatedAt: "t" };
          points.set(userId, row);
          return row;
        },
      },
    },
  };
}

test("claim and release follow the session, and a forged userId cannot take someone else's seat", async () => {
  const holds = createSeatHolds(() => 10_000);
  const routes = createCasinoRoutes(ctxWith({ tok_a: { id: "usr_a" }, tok_b: { id: "usr_b" } }, holds));
  assert.equal((await routes["POST /casino/seats/claim"]({ seatId: T1, userId: "usr_b" }, params("tok_a"))).seatId, T1);
  await assert.rejects(routes["POST /casino/seats/claim"]({ seatId: T1, userId: "usr_a" }, params("tok_b")), (e) => e.name === "seat_taken");
  assert.deepEqual(await routes["GET /casino/seats"]({}, params(null)), { seats: [T1] });
  assert.deepEqual(await routes["POST /casino/seats/release"]({ userId: "usr_b" }, params("tok_a")), { released: true });
  assert.deepEqual((await routes["GET /casino/seats"]({}, params(null))).seats, []);
  await assert.rejects(routes["POST /casino/seats/claim"]({}, params(null)), (e) => e.code === "unauthorized");
  await assert.rejects(routes["POST /casino/seats/claim"]({ seatId: "nope" }, params("tok_a")), (e) => e.name === "unknown_seat");
});

test("PUT /me/return stores the contract pose for the session user and GET reads it back", async () => {
  const routes = createCasinoRoutes(ctxWith({ tok_a: { id: "usr_a" }, tok_b: { id: "usr_b" } }, createSeatHolds(() => 1)));
  const saved = await routes["PUT /me/return"]({ seatId: T2, x: 999, z: -999, yaw: 4, userId: "usr_b" }, params("tok_a"));
  assert.equal(saved.return.seatId, T2);
  assert.notEqual(saved.return.x, 999);
  assert.equal(saved.return.place, "openpoker");
  assert.deepEqual(await routes["GET /me/return"]({ userId: "usr_a" }, params("tok_b")), { return: null });
  assert.equal((await routes["GET /me/return"]({}, params("tok_a"))).return.seatId, T2);
  assert.deepEqual(await routes["GET /me/return"]({}, params(null)), { return: null });
  await assert.rejects(routes["PUT /me/return"]({ seatId: T1 }, params(null)), (e) => e.code === "unauthorized");
});

test("a player the hostess has not admitted cannot hold a seat", async () => {
  const holds = createSeatHolds(() => 1);
  holds.claim("usr_a", "t1_s90");
  const routes = createCasinoRoutes({
    ...ctxWith({ tok_a: { id: "usr_a" } }, holds),
    casinoEntryConfig: { minimum: 1000, demoChips: 0 },
  });
  await assert.rejects(
    routes["POST /casino/seats/claim"]({ seatId: "t1_s30" }, params("tok_a")),
    (e) => e.name === "not_admitted",
  );
  assert.deepEqual(holds.list(), [], "the refused claim also drops any chair they already held");
});

test("seat writes are budgeted per client", async () => {
  const routes = createCasinoRoutes(ctxWith({ tok_a: { id: "usr_a" } }, createSeatHolds(() => 1)));
  for (let i = 0; i < CASINO_SEAT_RATE.burst; i += 1) {
    await routes["POST /casino/seats/claim"]({ seatId: T1 }, params("tok_a", "10.9.0.1"));
  }
  await assert.rejects(routes["POST /casino/seats/claim"]({ seatId: T1 }, params("tok_a", "10.9.0.1")));
  assert.equal((await routes["POST /casino/seats/claim"]({ seatId: T1 }, params("tok_a", "10.9.0.2"))).seatId, T1);
});
