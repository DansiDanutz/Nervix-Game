import test from "node:test";
import assert from "node:assert/strict";
import {
  INITIAL_ARRIVAL, createArrivalStore, downloaded, failed, prepared, progressFraction, progressLabel, received, skipWait, started,
} from "./arrivalLoad.ts";

const MB = 1024 * 1024;

test("the load moves idle -> downloading -> preparing -> ready, each step a new frozen state", () => {
  const a = started(INITIAL_ARRIVAL);
  const b = received(a, 5 * MB, 10 * MB);
  const c = downloaded(b);
  const d = prepared(c);
  assert.deepEqual([INITIAL_ARRIVAL.phase, a.phase, b.phase, c.phase, d.phase], ["idle", "downloading", "downloading", "preparing", "ready"]);
  for (const s of [INITIAL_ARRIVAL, a, b, c, d]) assert.ok(Object.isFrozen(s));
  assert.equal(INITIAL_ARRIVAL.phase, "idle");
});

test("bytes only count while downloading, and a finished load never goes back", () => {
  const ready = prepared(downloaded(started(INITIAL_ARRIVAL)));
  assert.equal(received(ready, 1, 2), ready);
  assert.equal(started(ready), ready);
  assert.equal(failed(ready), ready);
  assert.equal(prepared(INITIAL_ARRIVAL), INITIAL_ARRIVAL);
});

test("a failure is terminal and stops the overlay", () => {
  const f = failed(received(started(INITIAL_ARRIVAL), 1, 10));
  assert.equal(f.phase, "failed");
  assert.equal(downloaded(f), f);
});

test("progress is real bytes over the expected total, up to 90%, then 95% while preparing", () => {
  const s = started(INITIAL_ARRIVAL);
  assert.equal(progressFraction(s), 0);
  assert.equal(progressFraction(received(s, 5 * MB, 10 * MB)), 0.45);
  assert.equal(progressFraction(received(s, 20 * MB, 10 * MB)), 0.9);
  assert.equal(progressFraction(received(s, 5 * MB, null)), null);
  assert.equal(progressFraction(downloaded(s)), 0.95);
  assert.equal(progressFraction(prepared(downloaded(s))), 1);
});

test("the label says what is happening, in megabytes", () => {
  const s = started(INITIAL_ARRIVAL);
  assert.equal(progressLabel(received(s, 4.2 * MB, 12.5 * MB)), "Downloading the square: 4.2 of 12.5 MB");
  assert.equal(progressLabel(received(s, 3 * MB, null)), "Downloading the square: 3.0 MB");
  assert.equal(progressLabel(downloaded(s)), "Setting out the square…");
  assert.equal(progressLabel(s), "Downloading the square…");
});

test("the store hands out the latest state and notifies subscribers until they leave", () => {
  const store = createArrivalStore();
  const seen: string[] = [];
  const leave = store.subscribe(() => seen.push(store.get().phase));
  store.update(started);
  store.update((s) => received(s, 1, 2));
  leave();
  store.update(downloaded);
  assert.deepEqual(seen, ["downloading", "downloading"]);
  assert.equal(store.get().phase, "preparing");
});

test("entering early ends the wait without ending the download", () => {
  const s = received(started(INITIAL_ARRIVAL), 1 * MB, 10 * MB);
  const early = skipWait(s);
  assert.ok(Object.isFrozen(early));
  assert.equal(early.phase, "downloading");
  assert.equal(early.skipped, true);
  assert.equal(s.skipped, false);
  assert.equal(skipWait(early), early);
  assert.equal(received(early, 2 * MB, 10 * MB).skipped, true);
});
