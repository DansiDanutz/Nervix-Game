import test from "node:test";
import assert from "node:assert/strict";
import { isMarketHash, MARKET_HASH, withoutHash } from "./marketRoute.ts";

test("only #market opens the public page", () => {
  assert.equal(MARKET_HASH, "#market");
  assert.equal(isMarketHash("#market"), true);
  for (const hash of ["", "#", "#square", "#market-x", "#Market", "market"]) assert.equal(isMarketHash(hash), false, hash);
});

test("closing keeps the page and its query and drops the hash", () => {
  assert.equal(withoutHash("/", ""), "/");
  assert.equal(withoutHash("/", "?district=nervix_city_district_01"), "/?district=nervix_city_district_01");
});
