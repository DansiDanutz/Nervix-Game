/**
 * Route-to-authorizer map (M4 acceptance, plan 2.2, threat T7): every write on
 * a house or a plot runs a named authorizer, read off the real route table
 * (deed-authority.mjs marks each guarded handler with the authorizer it runs),
 * so this map cannot drift from what runs. The draft authority never guards a
 * route that changes a live house; publishing always goes through authorizePublish,
 * closing through authorizeHouseClose (ownership only: an owner can always close).
 */
import test from "node:test";
import assert from "node:assert/strict";

import { createRoutes } from "../src/routes/index.mjs";
import { createContext } from "../src/routes/context.mjs";
import { AUTHORITIES, guardedBy } from "../src/routes/deed-authority.mjs";
import { isWriteRoute, PUBLIC_DEMO_DISABLED } from "../src/routes/public-demo-policy.mjs";

const routes = createRoutes(createContext({ env: {} }));

export const ROUTE_AUTHORITY = Object.freeze({
  "POST /me/deed/founding-merchant": "authorizeFoundingClaim",
  "POST /plots/:plotId/hold": "authorizePlotHold",
  "DELETE /plots/:plotId/hold": "authorizePlotHold",
  "PATCH /houses/:propertyId/draft": "authorizeDraftEdit",
  "PATCH /houses/:propertyId/profile": "authorizeHouseEdit",
  "POST /houses/:propertyId/listings": "authorizeHouseEdit",
  "PATCH /houses/:propertyId/listings/:listingId": "authorizeHouseEdit",
  "POST /houses/:propertyId/publish": "authorizePublish",
  "POST /houses/:propertyId/unpublish": "authorizeHouseClose",
});

/** Routes whose effect is visible on an open house (live): never behind the draft authority. */
const LIVE = Object.freeze([
  "PATCH /houses/:propertyId/profile", "POST /houses/:propertyId/listings", "PATCH /houses/:propertyId/listings/:listingId",
  "POST /houses/:propertyId/publish", "POST /houses/:propertyId/unpublish",
]);

const houseOrPlotWrites = () => Object.keys(routes).filter((k) => isWriteRoute(k) && (/^\w+ \/(houses|plots)\//.test(k) || k === "POST /me/deed/founding-merchant"));

test("every house and plot write route is in the map, and the map names only real routes", () => {
  assert.deepEqual(houseOrPlotWrites().sort(), Object.keys(ROUTE_AUTHORITY).sort());
});

test("each route runs exactly the authorizer the map names", () => {
  for (const [key, authority] of Object.entries(ROUTE_AUTHORITY)) {
    assert.equal(routes[key].authority, authority, key);
    assert.ok(AUTHORITIES[authority], `${authority} is a known authorizer`);
  }
});

test("T7: the draft authority guards no live route; publish needs authorizePublish; closing needs only ownership", () => {
  for (const key of LIVE) assert.notEqual(ROUTE_AUTHORITY[key], "authorizeDraftEdit", key);
  assert.deepEqual(Object.keys(ROUTE_AUTHORITY).filter((k) => ROUTE_AUTHORITY[k] === "authorizeDraftEdit"), ["PATCH /houses/:propertyId/draft"]);
  assert.equal(ROUTE_AUTHORITY["POST /houses/:propertyId/publish"], "authorizePublish");
  assert.equal(ROUTE_AUTHORITY["POST /houses/:propertyId/unpublish"], "authorizeHouseClose");
});

test("the mark is the authorizer that runs: a denying authorizer stops the handler", async () => {
  let ran = false;
  const ctx = { db: { store: { getSession: async () => null, getHouse: async () => null, listMerchantsByOwner: async () => [] } } };
  const route = guardedBy(ctx, "authorizeDraftEdit", async () => { ran = true; return {}; });
  assert.equal(route.authority, "authorizeDraftEdit");
  await assert.rejects(route({}, { propertyId: "prop_x", req: { headers: {} } }), (e) => e.code === "unauthorized");
  assert.equal(ran, false);
  assert.throws(() => guardedBy(ctx, "authorizeNothing", async () => ({})), /unknown authorizer/);
});

test("every Deed flow write is disabled in the public demo", () => {
  for (const key of ["POST /me/deed/founding-merchant", "POST /plots/:plotId/hold", "DELETE /plots/:plotId/hold", "PATCH /houses/:propertyId/draft", "POST /houses/:propertyId/publish", "POST /houses/:propertyId/unpublish"]) {
    assert.ok(PUBLIC_DEMO_DISABLED.includes(key), key);
  }
});
