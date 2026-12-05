// Run from app/: node --test src/net/api/casino.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import type { Call } from "./http.ts";
import { casinoEndpoints, parseCasinoEntry } from "./casino.ts";

test("GET /casino/entry is read with no body: the server decides from the session", async () => {
  const calls: unknown[][] = [];
  const call = (async (...args: unknown[]) => {
    calls.push(args);
    return { status: "admitted", admitted: true, chips: 5000, minimum: 1000, demo: true };
  }) as Call;
  const entry = await casinoEndpoints(call).casinoEntry();
  assert.deepEqual(calls, [["/casino/entry"]]);
  assert.equal(entry?.status, "admitted");
});

test("the three server answers parse, and unknown fields are dropped", () => {
  assert.deepEqual(parseCasinoEntry({ status: "admitted", admitted: true, chips: 5000, minimum: 1000, demo: true, extra: "x" }),
    { status: "admitted", chips: 5000, minimum: 1000, demo: true });
  assert.deepEqual(parseCasinoEntry({ status: "short", admitted: false, chips: 400, minimum: 1000, shortBy: 600, demo: true }),
    { status: "short", chips: 400, minimum: 1000, demo: true });
  assert.deepEqual(parseCasinoEntry({ status: "sign_in", admitted: false, chips: null, minimum: 1000, demo: true }),
    { status: "sign_in", chips: null, minimum: 1000, demo: true });
});

test("a malformed or self-contradicting answer is never read as admission", () => {
  for (const body of [
    null, "admitted", {}, { status: "vip", chips: 1, minimum: 0 },
    { status: "admitted", admitted: true, chips: 10, minimum: 1000, demo: true },
    { status: "admitted", admitted: false, chips: 5000, minimum: 1000, demo: true },
    { status: "admitted", admitted: true, chips: -1, minimum: 0, demo: true },
    { status: "short", admitted: false, chips: 5000, minimum: 1000, demo: true },
    { status: "admitted", admitted: true, chips: "5000", minimum: 1000, demo: true },
  ]) assert.equal(parseCasinoEntry(body), null, JSON.stringify(body));
});
