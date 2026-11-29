import test from "node:test";
import assert from "node:assert/strict";
import { createWorldRefresh } from "./worldRefresh.ts";

test("B3/B5: each request bumps the version and tells every listener once", () => {
  const refresh = createWorldRefresh();
  const seen: number[] = [];
  const stop = refresh.subscribe(() => seen.push(refresh.version()));
  assert.equal(refresh.version(), 0);
  refresh.request();
  refresh.request();
  assert.deepEqual(seen, [1, 2]);
  stop();
  refresh.request();
  assert.deepEqual(seen, [1, 2], "an unsubscribed listener hears nothing");
  assert.equal(refresh.version(), 3);
});

test("a throwing listener does not stop the others", () => {
  const refresh = createWorldRefresh();
  let heard = 0;
  refresh.subscribe(() => { throw new Error("boom"); });
  refresh.subscribe(() => { heard += 1; });
  assert.doesNotThrow(() => refresh.request());
  assert.equal(heard, 1);
});
