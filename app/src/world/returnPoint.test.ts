import test from "node:test";
import assert from "node:assert/strict";

import { SEAT_SPEC } from "./seats.ts";
import {
  clearSeatPending,
  markSeatPending,
  parseSeatReturn,
  readSeatReturn,
  bootResume,
  resumeFromSearch,
  seatPending,
  seatReturn,
  withReturnQuery,
  writeSeatReturn,
  type KeyValue,
} from "./returnPoint.ts";

const seat = SEAT_SPEC.seats.find((s) => s.id === "t2_s330")!;

function memory(): KeyValue {
  const bag = new Map<string, string>();
  return {
    getItem: (k) => bag.get(k) ?? null,
    setItem: (k, v) => { bag.set(k, v); },
    removeItem: (k) => { bag.delete(k); },
  };
}

test("the launch URL keeps the app and adds a return address with resume=seat", () => {
  const href = withReturnQuery("https://openplayers.e2e.test/play", "https://world.example/town?x=1#top");
  const url = new URL(href);
  assert.equal(url.origin + url.pathname, "https://openplayers.e2e.test/play");
  const back = new URL(url.searchParams.get("return") ?? "");
  assert.equal(back.origin + back.pathname, "https://world.example/town");
  assert.equal(back.searchParams.get("resume"), "seat");
  assert.equal(back.searchParams.get("x"), "1");
  assert.equal(back.hash, "");
});

test("resume is only the seat param", () => {
  assert.equal(resumeFromSearch("?resume=seat"), true);
  assert.equal(resumeFromSearch("resume=seat"), true);
  assert.equal(resumeFromSearch("?resume=1"), false);
  assert.equal(resumeFromSearch(""), false);
});

test("a pose is accepted only when it is that contract seat", () => {
  const pose = seatReturn(seat);
  assert.equal(parseSeatReturn(pose)?.seatId, seat.id);
  assert.equal(parseSeatReturn({ ...pose, x: pose.x + 3 }), null);
  assert.equal(parseSeatReturn({ ...pose, seatId: "nope" }), null);
  assert.equal(parseSeatReturn({ ...pose, place: "plaza" }), null);
  assert.equal(parseSeatReturn({ ...pose, userId: "usr_other" })?.x, seat.x);
});

test("the browser copy round-trips, and resume reads it only with the param", () => {
  const store = memory();
  assert.equal(readSeatReturn(store), null);
  writeSeatReturn(store, seatReturn(seat));
  assert.equal(readSeatReturn(store)?.seatId, seat.id);
  assert.deepEqual(bootResume("", store), { asked: false, pose: null });
  assert.deepEqual(bootResume("?resume=seat", memory()), { asked: true, pose: null });
  assert.equal(bootResume("?resume=seat", store).pose?.seatId, seat.id);
  markSeatPending(store);
  assert.equal(seatPending(store), true);
  clearSeatPending(store);
  assert.equal(seatPending(store), false);
});
