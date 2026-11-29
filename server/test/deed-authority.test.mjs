/**
 * M4 authorizers (house-authority.mjs, plan 2.2, T7): authorizePlotHold,
 * authorizeDraftEdit, authorizeHouseClose and the plot-hold part of authorizePublish.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { LEVELS } from "../src/entitlement.mjs";
import { authorizeDraftEdit, authorizeHouseClose, authorizePlotHold, authorizePublish } from "../src/house-authority.mjs";

const owner = { id: "usr_a" };
const stranger = { id: "usr_b" };
const verified = Object.freeze({ id: "mer_a", ownerId: "usr_a", verified: true, suspended: false });
const pending = Object.freeze({ ...verified, verified: false });
const site = Object.freeze({ propertyId: "prop_a", ownerId: "usr_a", merchantId: "mer_a", stage: "construction" });
const denial = (fn, code) => assert.throws(fn, (e) => e.code === code, `expected ${code}`);

test("a pending merchant member may hold a plot and edit the draft", () => {
  assert.equal(authorizePlotHold({ user: owner, level: LEVELS.BUILD, merchant: pending }), true);
  assert.equal(authorizeDraftEdit({ user: owner, level: LEVELS.BUILD, merchant: pending, house: site }), true);
  assert.equal(authorizeDraftEdit({ user: owner, level: LEVELS.BUILD, merchant: verified, house: { ...site, stage: "closed" } }), true);
});

test("holding a plot needs a session, build level, an own merchant in good standing", () => {
  denial(() => authorizePlotHold({ user: null, level: LEVELS.SIGNED_OUT, merchant: pending }), "unauthorized");
  denial(() => authorizePlotHold({ user: owner, level: LEVELS.BROWSE, merchant: pending }), "insufficient_level");
  denial(() => authorizePlotHold({ user: owner, level: LEVELS.BUILD, merchant: null }), "not_merchant");
  denial(() => authorizePlotHold({ user: stranger, level: LEVELS.BUILD, merchant: pending }), "cross_owner");
  denial(() => authorizePlotHold({ user: owner, level: LEVELS.BUILD, merchant: { ...pending, suspended: true } }), "suspended");
});

test("draft edits: own house only, never a suspended merchant, never another merchant's house", () => {
  denial(() => authorizeDraftEdit({ user: null, level: LEVELS.SIGNED_OUT, merchant: pending, house: site }), "unauthorized");
  denial(() => authorizeDraftEdit({ user: owner, level: LEVELS.BUILD, merchant: pending, house: null }), "unknown_house");
  denial(() => authorizeDraftEdit({ user: owner, level: LEVELS.BROWSE, merchant: pending, house: site }), "insufficient_level");
  denial(() => authorizeDraftEdit({ user: stranger, level: LEVELS.BUILD, merchant: { ...pending, ownerId: "usr_b" }, house: site }), "cross_owner");
  denial(() => authorizeDraftEdit({ user: owner, level: LEVELS.BUILD, merchant: pending, house: { ...site, merchantId: "mer_x" } }), "cross_owner");
  denial(() => authorizeDraftEdit({ user: owner, level: LEVELS.BUILD, merchant: { ...pending, suspended: true }, house: site }), "suspended");
});

test("T7: a draft authority never edits an open (live) house", () => {
  denial(() => authorizeDraftEdit({ user: owner, level: LEVELS.BUILD, merchant: verified, house: { ...site, stage: "open" } }), "house_open");
});

const publishArgs = Object.freeze({
  user: owner, level: LEVELS.BUILD, merchant: verified, house: site,
  membership: { build: true }, passport: { merchantId: "mer_a", status: "approved" }, offer: { ok: true }, placement: { ok: true },
});

test("publishing needs the plot: a live hold or a permanent placement", () => {
  assert.equal(authorizePublish(publishArgs), true);
  for (const placement of [null, undefined, { ok: false, code: "hold_expired" }]) {
    denial(() => authorizePublish({ ...publishArgs, placement }), placement?.code ?? "plot_required");
  }
  denial(() => authorizePublish({ ...publishArgs, placement: { ok: false, code: "plot_required" } }), "plot_required");
});

test("a pending merchant can hold and draft but not publish; a verified one without membership cannot either", () => {
  denial(() => authorizePublish({ ...publishArgs, merchant: pending }), "unverified_merchant");
  denial(() => authorizePublish({ ...publishArgs, membership: { build: false } }), "membership_required");
  denial(() => authorizePublish({ ...publishArgs, user: stranger }), "cross_owner");
});

test("closing a house needs only ownership: no level, verification, membership or passport (R3)", () => {
  const open = { ...site, stage: "open" };
  assert.equal(authorizeHouseClose({ user: owner, level: LEVELS.SIGNED_OUT, merchant: pending, house: open }), true);
  assert.equal(authorizeHouseClose({ user: owner, level: LEVELS.BROWSE, merchant: { ...verified, suspended: true }, house: open }), true);
  denial(() => authorizeHouseClose({ user: null, merchant: verified, house: open }), "unauthorized");
  denial(() => authorizeHouseClose({ user: owner, merchant: verified, house: null }), "unknown_house");
  denial(() => authorizeHouseClose({ user: owner, merchant: null, house: open }), "not_merchant");
  denial(() => authorizeHouseClose({ user: stranger, merchant: { ...verified, ownerId: "usr_b" }, house: open }), "cross_owner");
  denial(() => authorizeHouseClose({ user: owner, merchant: verified, house: { ...open, merchantId: "mer_x" } }), "cross_owner");
  denial(() => authorizeHouseClose({ user: owner, merchant: verified, house: { ...open, ownerId: "usr_b" } }), "cross_owner");
});
