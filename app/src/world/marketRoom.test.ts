import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  bearingInFrame,
  MARKET_ROOM,
  MARKET_ROOM_SOURCE,
  nearestFreeMarketSeat,
  occupiedMarketSeats,
  parseMarketRoom,
  screenInReach,
  seatedLookYaw,
  type FrameAt,
} from "./marketRoom.ts";

const CONTRACT = JSON.parse(readFileSync(new URL("../../../shared/contracts/market-room.json", import.meta.url), "utf8"));
const forward = (yaw: number) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });

test("the TypeScript copy matches the shared contract exactly", () => {
  assert.deepEqual(MARKET_ROOM_SOURCE, CONTRACT);
});

test("the parsed room is frozen and carries the contract's seats, screen, reaches, limits and disclaimer", () => {
  assert.ok(Object.isFrozen(MARKET_ROOM) && Object.isFrozen(MARKET_ROOM.seats) && Object.isFrozen(MARKET_ROOM.screen) && Object.isFrozen(MARKET_ROOM.limits));
  assert.deepEqual(MARKET_ROOM.seats.map((s) => s.id), CONTRACT.corner.seats.map((s: { id: string }) => s.id));
  for (const [i, seat] of MARKET_ROOM.seats.entries()) {
    assert.ok(Object.isFrozen(seat));
    assert.deepEqual([seat.x, seat.z, seat.yaw], [...CONTRACT.corner.seats[i].position, CONTRACT.corner.seats[i].yaw]);
  }
  assert.deepEqual([MARKET_ROOM.screen.x, MARKET_ROOM.screen.y, MARKET_ROOM.screen.z], CONTRACT.corner.screen.anchor);
  assert.equal(MARKET_ROOM.screen.yaw, CONTRACT.corner.screen.yaw);
  assert.equal(MARKET_ROOM.screen.width, CONTRACT.corner.screen.width);
  assert.equal(MARKET_ROOM.screen.height, CONTRACT.corner.screen.height);
  assert.equal(MARKET_ROOM.seatReach, CONTRACT.corner.seat_reach_m);
  assert.equal(MARKET_ROOM.screenReach, CONTRACT.corner.screen_reach_m);
  assert.equal(MARKET_ROOM.disclaimer, CONTRACT.disclaimer);
  assert.equal(MARKET_ROOM.tipsScheduleHours, 12);
  assert.equal(MARKET_ROOM.limits.text.headline, 160);
  assert.equal(MARKET_ROOM.limits.lists.setups, 6);
  assert.deepEqual(
    [MARKET_ROOM.limits.text.regime, MARKET_ROOM.limits.text.timeframe, MARKET_ROOM.limits.text.source, MARKET_ROOM.limits.text.fear_greed_label, MARKET_ROOM.limits.text.outcome_status],
    [40, 20, 80, 40, 40],
    "the server's own caps, field by field",
  );
  assert.ok(MARKET_ROOM.limits.symbol.test("BTC") && !MARKET_ROOM.limits.symbol.test("btc"));
});

test("every seat's look yaw points the sitter at the screen", () => {
  const { screen } = MARKET_ROOM;
  for (const seat of MARKET_ROOM.seats) {
    const d = Math.hypot(screen.x - seat.x, screen.z - seat.z);
    const f = forward(seat.yaw);
    assert.ok(Math.abs(f.x - (screen.x - seat.x) / d) < 1e-3 && Math.abs(f.z - (screen.z - seat.z) / d) < 1e-3, seat.id);
  }
});

test("a seat is offered within reach, the nearest first, and never one somebody sits on", () => {
  const [a, b] = MARKET_ROOM.seats;
  assert.equal(nearestFreeMarketSeat(MARKET_ROOM, a.x, a.z + 0.5, new Set())?.id, a.id);
  assert.equal(nearestFreeMarketSeat(MARKET_ROOM, b.x, b.z, new Set())?.id, b.id);
  assert.equal(nearestFreeMarketSeat(MARKET_ROOM, a.x, a.z, new Set([a.id]))?.id, b.id, "the neighbour, a metre away, is in reach");
  assert.equal(nearestFreeMarketSeat(MARKET_ROOM, a.x, a.z + MARKET_ROOM.seatReach + 0.1, new Set()), null);
  assert.equal(nearestFreeMarketSeat(MARKET_ROOM, 19, 0.6, new Set()), null, "nothing from the spawn");
});

test("a seat is taken while another player stands on it", () => {
  const [a, b] = MARKET_ROOM.seats;
  const taken = occupiedMarketSeats(MARKET_ROOM, [{ x: a.x + 0.1, z: a.z }, { x: 0, z: 0 }]);
  assert.deepEqual([...taken], [a.id]);
  assert.equal(taken.has(b.id), false);
  assert.equal(occupiedMarketSeats(MARKET_ROOM, []).size, 0);
});

test("the screen answers a click from every seat and not from the spawn", () => {
  for (const seat of MARKET_ROOM.seats) assert.equal(screenInReach(MARKET_ROOM, seat.x, seat.z), true, seat.id);
  assert.equal(screenInReach(MARKET_ROOM, 19, 0.6), false);
  assert.equal(screenInReach(MARKET_ROOM, Number.NaN, 0), false);
});

test("the parser refuses a contract of another version or with a broken seat", () => {
  assert.throws(() => parseMarketRoom({ ...CONTRACT, version: 2 }), /version/);
  const broken = structuredClone(CONTRACT);
  broken.corner.seats[0].position = ["a", 1];
  assert.throws(() => parseMarketRoom(broken), /seat/);
  const noScreen = structuredClone(CONTRACT);
  noScreen.corner.screen.width = -1;
  assert.throws(() => parseMarketRoom(noScreen), /screen/);
});

test("bearings: ahead is 0, right is positive, left negative", () => {
  const frame = { camera: { x: 0, y: 2, z: 0 }, target: { x: 0, y: 2, z: -6 } };
  assert.equal(bearingInFrame(frame, { x: 0, z: -5 }), 0);
  assert.ok(Math.abs(bearingInFrame(frame, { x: 5, z: -5 }) - Math.PI / 4) < 1e-12, "east is right when facing north");
  assert.ok(bearingInFrame(frame, { x: -1, z: -5 }) < 0);
});

test("the seated look turns a camera with a shoulder offset until the screen is in the middle", () => {
  const SHOULDER = 1.3;
  const BACK = 3;
  // A camera behind the player and off to their right, gazing parallel to their facing (cameraRig.ts).
  const frameAt: FrameAt = (at, yaw) => {
    const f = forward(yaw);
    const right = { x: -f.z, z: f.x };
    const camera = { x: at.x - f.x * BACK + right.x * SHOULDER, y: 2, z: at.z - f.z * BACK + right.z * SHOULDER };
    return { camera, target: { x: camera.x + f.x * 6, y: 2, z: camera.z + f.z * 6 } };
  };
  for (const seat of MARKET_ROOM.seats) {
    const before = bearingInFrame(frameAt(seat, seat.yaw), MARKET_ROOM.screen);
    assert.ok(before < -0.1, `${seat.id}: the shoulder offset puts the screen to the left (${before.toFixed(3)})`);
    const yaw = seatedLookYaw(seat, MARKET_ROOM.screen, frameAt);
    assert.ok(Math.abs(bearingInFrame(frameAt(seat, yaw), MARKET_ROOM.screen)) < 1e-4, seat.id);
    assert.ok(yaw > seat.yaw && yaw - seat.yaw < 0.3, `${seat.id}: a small turn to the left`);
  }
});
