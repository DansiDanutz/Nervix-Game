import test from "node:test";
import assert from "node:assert/strict";

import { LEVELS } from "../src/entitlement.mjs";
import {
  authorizeHouseEdit,
  authorizeMerchantEdit,
  canEditHouse,
  validateHouseProfile,
  HouseProfileError,
} from "../src/house-authority.mjs";

const owner = { id: "usr_openplayers" };
const other = { id: "usr_test" };
const openplayers = { id: "mer_openplayers", ownerId: "usr_openplayers", verified: true, suspended: false };
const testMerchant = { id: "mer_test", ownerId: "usr_test", verified: true, suspended: false };
const openplayersHouse = { propertyId: "prop_openplayers", ownerId: "usr_openplayers", merchantId: "mer_openplayers" };

const denial = (fn, code) => assert.throws(fn, (e) => e.code === code, `expected ${code}`);

test("verified merchant owner with build eligibility may edit their own house", () => {
  assert.equal(authorizeHouseEdit({ user: owner, level: LEVELS.BUILD, merchant: openplayers, house: openplayersHouse }), true);
});

test("visitors are read-only", () => {
  denial(() => authorizeHouseEdit({ user: null, level: LEVELS.SIGNED_OUT, merchant: null, house: openplayersHouse }), "unauthorized");
  denial(() => authorizeHouseEdit({ user: { id: "usr_visitor" }, level: LEVELS.BROWSE, merchant: null, house: openplayersHouse }), "insufficient_level");
});

test("a subscription alone never grants merchant authority", () => {
  denial(() => authorizeHouseEdit({ user: { id: "usr_sub" }, level: LEVELS.BUILD, merchant: null, house: openplayersHouse }), "not_merchant");
});

test("an unverified merchant cannot customise", () => {
  denial(() => authorizeHouseEdit({ user: owner, level: LEVELS.BUILD, merchant: { ...openplayers, verified: false }, house: openplayersHouse }), "unverified_merchant");
});

test("a suspended merchant cannot customise", () => {
  denial(() => authorizeHouseEdit({ user: owner, level: LEVELS.BUILD, merchant: { ...openplayers, suspended: true }, house: openplayersHouse }), "suspended");
});

test("existing eligibility is respected: a verified merchant without build level is denied", () => {
  denial(() => authorizeHouseEdit({ user: owner, level: LEVELS.BROWSE, merchant: openplayers, house: openplayersHouse }), "insufficient_level");
});

test("a verified merchant cannot edit another owner's house", () => {
  denial(() => authorizeHouseEdit({ user: other, level: LEVELS.BUILD, merchant: testMerchant, house: openplayersHouse }), "cross_owner");
});

test("a merchant record belonging to someone else is never accepted", () => {
  denial(() => authorizeHouseEdit({ user: other, level: LEVELS.BUILD, merchant: openplayers, house: openplayersHouse }), "cross_owner");
});

test("a house bound to a different merchant of the same owner is denied", () => {
  denial(() => authorizeHouseEdit({ user: owner, level: LEVELS.BUILD, merchant: { ...openplayers, id: "mer_other" }, house: openplayersHouse }), "cross_owner");
});

test("unknown house is reported before any permission detail", () => {
  denial(() => authorizeHouseEdit({ user: owner, level: LEVELS.BUILD, merchant: openplayers, house: null }), "unknown_house");
});

test("canEditHouse mirrors the authorisation without throwing", () => {
  assert.equal(canEditHouse({ user: owner, level: LEVELS.BUILD, merchant: openplayers, house: openplayersHouse }), true);
  assert.equal(canEditHouse({ user: other, level: LEVELS.BUILD, merchant: testMerchant, house: openplayersHouse }), false);
});

test("merchant-level edits require the verified owner", () => {
  assert.equal(authorizeMerchantEdit({ user: owner, level: LEVELS.BUILD, merchant: openplayers }), true);
  denial(() => authorizeMerchantEdit({ user: other, level: LEVELS.BUILD, merchant: openplayers }), "cross_owner");
  denial(() => authorizeMerchantEdit({ user: owner, level: LEVELS.BUILD, merchant: null }), "not_merchant");
  denial(() => authorizeMerchantEdit({ user: null, level: LEVELS.SIGNED_OUT, merchant: openplayers }), "unauthorized");
});

test("profile validation keeps only whitelisted, bounded fields", () => {
  const p = validateHouseProfile({
    welcome: "  Welcome to OpenPlayers  ",
    decor: { theme: "salon", accent: "#C9A441", banner: true, extra: "x" },
    display: { featuredListingIds: ["a", "b"], showApp: true },
    websiteUrl: "https://openplayers.live/",
    ownerId: "usr_attacker",
  });
  assert.deepEqual(p, {
    welcome: "Welcome to OpenPlayers",
    decor: { theme: "salon", accent: "#c9a441", banner: true },
    display: { featuredListingIds: ["a", "b"], showApp: true },
    websiteUrl: "https://openplayers.live/",
  });
});

test("profile validation rejects unsafe or oversized input", () => {
  assert.throws(() => validateHouseProfile({ welcome: "x".repeat(281) }), HouseProfileError);
  assert.throws(() => validateHouseProfile({ decor: { theme: "neon" } }), HouseProfileError);
  assert.throws(() => validateHouseProfile({ decor: { accent: "red" } }), HouseProfileError);
  assert.throws(() => validateHouseProfile({ websiteUrl: "javascript:alert(1)" }), HouseProfileError);
  assert.throws(() => validateHouseProfile({ websiteUrl: "https://nervixpay.live/l/abc" }), HouseProfileError);
  assert.throws(() => validateHouseProfile({ display: { featuredListingIds: Array(7).fill("a") } }), HouseProfileError);
  assert.throws(() => validateHouseProfile({ welcome: "<script>x</script>" }), HouseProfileError);
});

test("a partial profile only carries the fields supplied", () => {
  assert.deepEqual(validateHouseProfile({ welcome: "Hi" }), { welcome: "Hi" });
});
