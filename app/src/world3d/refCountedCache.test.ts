// Run: node --test app/src/world3d/refCountedCache.test.ts (Node type stripping)
import test from "node:test";
import assert from "node:assert/strict";
import { refCountedCache } from "./refCountedCache.ts";

const tracked = (limit: number) => {
  const disposed: string[] = [];
  let made = 0;
  const cache = refCountedCache<{ key: string }>(limit, (key) => (made++, { key }), (v) => disposed.push(v.key));
  return { cache, disposed, made: () => made };
};

test("acquiring a cached key returns the same value and counts holders", () => {
  const { cache, made } = tracked(4);
  const a = cache.acquire("a");
  assert.equal(cache.acquire("a"), a);
  assert.equal(cache.refs("a"), 2);
  assert.equal(made(), 1);
  cache.release("a");
  assert.equal(cache.refs("a"), 1);
});

test("over the limit only unheld entries are evicted, oldest first, and disposed", () => {
  const { cache, disposed } = tracked(2);
  cache.acquire("a");
  cache.acquire("b");
  cache.release("b");
  cache.acquire("c");
  assert.deepEqual(disposed, ["b"], "a is still held, so the older a survives and b goes");
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("b"), false);
});

test("a held texture is never disposed: with every entry held the cache grows, then shrinks on release", () => {
  const { cache, disposed } = tracked(2);
  for (const k of ["a", "b", "c", "d"]) cache.acquire(k);
  assert.equal(cache.size, 4);
  assert.deepEqual(disposed, []);
  cache.release("b");
  assert.deepEqual(disposed, ["b"]);
  cache.release("a");
  assert.deepEqual(disposed, ["b", "a"]);
  assert.equal(cache.size, 2);
  cache.release("c");
  assert.equal(cache.size, 2, "within the limit an unheld entry stays cached for reuse");
  assert.equal(cache.has("c"), true);
});

test("releasing an unknown or unheld key is ignored, and a null create caches nothing", () => {
  const { cache, disposed } = tracked(1);
  cache.release("nope");
  cache.acquire("a");
  cache.release("a");
  cache.release("a");
  assert.equal(cache.refs("a"), 0);
  assert.deepEqual(disposed, []);
  const none = refCountedCache<string>(1, () => null, () => assert.fail("nothing to dispose"));
  assert.equal(none.acquire("x"), null);
  assert.equal(none.size, 0);
  assert.throws(() => refCountedCache(0, () => null, () => {}), /positive/);
});

test("a per-acquire factory builds a miss from data the key does not carry; a hit ignores it", () => {
  const cache = refCountedCache<string>(4, () => assert.fail("default create unused"), () => {});
  assert.equal(cache.acquire("L1|Fig | Jam", () => "Fig | Jam"), "Fig | Jam");
  assert.equal(cache.acquire("L1|Fig | Jam", () => assert.fail("hit never rebuilds")), "Fig | Jam");
  assert.equal(cache.refs("L1|Fig | Jam"), 2);
});
