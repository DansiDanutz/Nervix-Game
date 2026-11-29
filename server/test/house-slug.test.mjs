/** House slugs (M4 deep links): derived like migration 025's backfill; typed ones validated, never repaired. */
import test from "node:test";
import assert from "node:assert/strict";

import { SLUG, cleanSlug, slugBase, slugCandidates } from "../src/house-slug.mjs";

test("a name suggests a slug the way the migration backfill does", () => {
  assert.equal(slugBase("Copper Kettle!"), "copper-kettle");
  assert.equal(slugBase("  Café  Ümlaut  "), "cafe-umlaut");
  assert.equal(slugBase("Z"), "shop-z");
  assert.equal(slugBase(""), "shop-x");
  assert.equal(slugBase("!!!"), "shop-x");
  assert.equal(slugBase(null), "shop-x");
  assert.equal(slugBase("a".repeat(80)), "a".repeat(40));
  assert.equal(slugBase(`${"b".repeat(39)} c`), "b".repeat(39));
});

test("candidates are base, base-2, base-3 ..., all valid", () => {
  const c = slugCandidates("Lantern Books");
  assert.deepEqual(c.slice(0, 3), ["lantern-books", "lantern-books-2", "lantern-books-3"]);
  for (const s of c) assert.match(s, SLUG);
  assert.ok(Object.isFrozen(c));
});

test("a typed slug is lower-cased and validated, never repaired", () => {
  assert.equal(cleanSlug(" My-Shop "), "my-shop");
  for (const bad of ["ab", "-shop", "shop-", "sh op", "shop--x", "x".repeat(49), "ş-shop", 12, null, "<b>"]) {
    assert.throws(() => cleanSlug(bad), (e) => e.code === "invalid_slug", String(bad));
  }
});
