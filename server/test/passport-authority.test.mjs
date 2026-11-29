/**
 * Passport and publish authority (house-authority.mjs, plan sections 2.2 and
 * 7A, threats T7 and T22): authorizePassportRead, authorizePassportEdit and
 * authorizePublish.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { LEVELS } from "../src/entitlement.mjs";
import { authorizePassportRead, authorizePassportEdit, authorizePublish } from "../src/house-authority.mjs";

const owner = { id: "usr_a" };
const stranger = { id: "usr_b" };
const merchant = Object.freeze({ id: "mer_a", ownerId: "usr_a", verified: true, suspended: false });
const pending = Object.freeze({ ...merchant, verified: false });
const house = Object.freeze({ propertyId: "prop_a", ownerId: "usr_a", merchantId: "mer_a" });
const member = Object.freeze({ build: true, status: "active" });
const approved = Object.freeze({ merchantId: "mer_a", status: "approved" });

const denial = (fn, code) => assert.throws(fn, (e) => e.code === code, `expected ${code}`);
const liveOffer = Object.freeze({ ok: true });
const publish = (over = {}) => authorizePublish({ user: owner, level: LEVELS.BUILD, merchant, house, membership: member, passport: approved, offer: liveOffer, placement: { ok: true }, ...over });

test("the owner reads their passport whatever their standing; nobody else does", () => {
  assert.equal(authorizePassportRead({ user: owner, merchant: { ...merchant, suspended: true, verified: false } }), true);
  denial(() => authorizePassportRead({ user: null, merchant }), "unauthorized");
  denial(() => authorizePassportRead({ user: stranger, merchant }), "cross_owner");
  denial(() => authorizePassportRead({ user: owner, merchant: null }), "unknown_merchant");
});

test("a pending (unverified) merchant member builds a passport; verification is what the passport earns", () => {
  assert.equal(authorizePassportEdit({ user: owner, level: LEVELS.BUILD, merchant: pending }), true);
});

test("passport edits need build, ownership and good standing", () => {
  denial(() => authorizePassportEdit({ user: null, level: LEVELS.SIGNED_OUT, merchant }), "unauthorized");
  denial(() => authorizePassportEdit({ user: owner, level: LEVELS.BROWSE, merchant }), "insufficient_level");
  denial(() => authorizePassportEdit({ user: stranger, level: LEVELS.BUILD, merchant }), "cross_owner");
  denial(() => authorizePassportEdit({ user: owner, level: LEVELS.BUILD, merchant: null }), "unknown_merchant");
  denial(() => authorizePassportEdit({ user: owner, level: LEVELS.BUILD, merchant: { ...merchant, suspended: true } }), "suspended");
});

test("publish: verified owner, active merchant membership and approved passport", () => {
  assert.equal(publish(), true);
});

test("publish 403 without an approved passport (T22)", () => {
  denial(() => publish({ passport: null }), "passport_required");
  for (const status of ["incomplete", "ready", "rejected", "revoked"]) denial(() => publish({ passport: { ...approved, status } }), "passport_required");
  denial(() => publish({ passport: { ...approved, merchantId: "mer_other" } }), "passport_required");
});

test("publish re-validates the approved passport's offer live: a withdrawn or unknown offer verdict denies", () => {
  denial(() => publish({ offer: { ok: false, detail: { reason: "inactive" } } }), "passport_required");
  denial(() => publish({ offer: null }), "passport_required");
  denial(() => publish({ offer: undefined }), "passport_required");
});

test("payment without verification or passport cannot publish (T7)", () => {
  denial(() => publish({ merchant: pending }), "unverified_merchant");
  denial(() => publish({ merchant: pending, passport: null }), "unverified_merchant");
});

test("publish needs an active (or trial) merchant membership; grace, lapsed or creator-only do not count", () => {
  denial(() => publish({ membership: null }), "membership_required");
  denial(() => publish({ membership: { build: false, status: "grace" } }), "membership_required");
  denial(() => publish({ membership: { build: false, status: "active", plan: "creator" } }), "membership_required");
  denial(() => publish({ level: LEVELS.BROWSE }), "insufficient_level");
});

test("publish refuses another owner's house, a suspended merchant and a missing house", () => {
  denial(() => publish({ user: stranger }), "cross_owner");
  denial(() => publish({ house: { ...house, merchantId: "mer_other" } }), "cross_owner");
  denial(() => publish({ merchant: { ...merchant, suspended: true } }), "suspended");
  denial(() => publish({ house: null }), "unknown_house");
});
