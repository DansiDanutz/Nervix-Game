/**
 * GET /market's feed enforces the frozen market-room contract
 * (shared/contracts/market-room.json): the same text and list caps, refresh
 * hours, source name and disclaimer, so the server and the client's pinned
 * copy (app/src/world/marketRoom.ts) can never drift apart silently.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { MARKET_COUNT_LIMITS, MARKET_TEXT_LIMITS, TIPS_SOURCE } from "../src/market-sanitize.mjs";
import { MARKET_DISCLAIMER, MARKET_REFRESH_MS } from "../src/market-feed.mjs";

const contract = JSON.parse(readFileSync(new URL("../../shared/contracts/market-room.json", import.meta.url), "utf8"));
const HOUR_MS = 60 * 60 * 1000;

/** The server's short names for the two fields the contract spells out in full. */
const SERVER_TEXT_KEY = Object.freeze({ fear_greed_label: "label", outcome_status: "status" });

test("the contract is version 1, frozen, and serves /market", () => {
  assert.equal(contract.contract, "market-room");
  assert.equal(contract.version, 1);
  assert.equal(contract.frozen, true);
  assert.equal(contract.route, "/market");
});

test("every text cap the server enforces is the contract's, and none is missing on either side", () => {
  const expected = Object.fromEntries(
    Object.entries(contract.limits.text).map(([key, max]) => [SERVER_TEXT_KEY[key] ?? key, max]),
  );
  assert.deepEqual({ ...MARKET_TEXT_LIMITS }, expected);
});

test("the list caps match the contract", () => {
  assert.deepEqual({ ...MARKET_COUNT_LIMITS }, contract.limits.lists);
});

test("the refresh period, source name and disclaimer match the contract", () => {
  assert.equal(MARKET_REFRESH_MS, contract.refresh_hours * HOUR_MS);
  assert.equal(TIPS_SOURCE, contract.source);
  assert.equal(MARKET_DISCLAIMER, contract.disclaimer);
});
