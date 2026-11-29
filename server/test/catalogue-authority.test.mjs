/**
 * B1 authorizeCatalogueEdit (house-authority.mjs): a verified merchant edits
 * its catalogue; a pending merchant with a merchant membership (build level)
 * and a passport not yet approved edits it as a draft, never on a live house.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { LEVELS } from "../src/entitlement.mjs";
import { authorizeCatalogueEdit } from "../src/house-authority.mjs";

const owner = { id: "usr_a" };
const verified = Object.freeze({ id: "mer_a", ownerId: "usr_a", verified: true, suspended: false });
const pending = Object.freeze({ ...verified, verified: false });
const site = Object.freeze({ propertyId: "prop_a", ownerId: "usr_a", merchantId: "mer_a", published: false });
const args = (over) => ({ user: owner, level: LEVELS.BUILD, merchant: pending, house: null, passport: null, ...over });
const denial = (over, code) => assert.throws(() => authorizeCatalogueEdit(args(over)), (e) => e.code === code, `expected ${code}`);

test("a pending member drafts with no passport yet, or one incomplete, ready, rejected or revoked", () => {
  assert.equal(authorizeCatalogueEdit(args()), true);
  for (const status of ["incomplete", "ready", "rejected", "revoked"]) {
    assert.equal(authorizeCatalogueEdit(args({ passport: { status } })), true, status);
    assert.equal(authorizeCatalogueEdit(args({ passport: { status }, house: site })), true, `${status} with a construction site`);
  }
});

test("a verified merchant edits its catalogue, with or without a house", () => {
  assert.equal(authorizeCatalogueEdit(args({ merchant: verified })), true);
  assert.equal(authorizeCatalogueEdit(args({ merchant: verified, house: { ...site, published: true } })), true);
});

test("drafting needs a session, a membership, an own merchant in good standing, and no live house", () => {
  denial({ user: null, level: LEVELS.SIGNED_OUT }, "unauthorized");
  denial({ level: LEVELS.BROWSE }, "insufficient_level");
  denial({ merchant: null }, "not_merchant");
  denial({ user: { id: "usr_b" } }, "cross_owner");
  denial({ merchant: { ...pending, suspended: true } }, "suspended");
  denial({ house: { ...site, ownerId: "usr_b" } }, "cross_owner");
  denial({ house: { ...site, merchantId: "mer_other" } }, "cross_owner");
  denial({ house: { ...site, published: true } }, "unverified_merchant");
  denial({ passport: { status: "approved" } }, "unverified_merchant");
});
