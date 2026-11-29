/**
 * M14-lite Business Passport state machine (src/passport.mjs, plan section 7A).
 * Pure: no database, no network.
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  PASSPORT_STATUSES, PassportError, passportParts, statusAfterParts, statusAfterSuspension,
  approvePatch, rejectPatch, editPatch, applyChecks, cleanRejectReason, cleanNervixpayId, cleanListingId,
  passportView, websiteInstructions, newWebsiteToken, emptyPassport, passportVersion, mayResubmit, suspensionPatch,
} from "../src/passport.mjs";

const NOW = Date.parse("2026-11-28T12:00:00Z");
const T = new Date(NOW).toISOString();
const ALL = Object.freeze({ nervixpay: true, website: true, offer: true });
const NONE = Object.freeze({ nervixpay: false, website: false, offer: false });
const TOKEN = "a".repeat(32);

const complete = (extra = {}) => ({
  ...emptyPassport({ merchantId: "mer_a", ownerId: "usr_a", websiteToken: TOKEN }),
  nervixpayMerchantId: "demo_a", nervixpayCheckedAt: T,
  websiteOrigin: "https://shop.example.com", websiteMethod: "dns_txt", websiteVerifiedAt: T,
  offerListingId: "off_1", offerCheckedAt: T,
  ...extra,
});

const throwsCode = (fn, code) => assert.throws(fn, (e) => e instanceof PassportError && e.code === code, code);

test("the five statuses are the plan's", () => {
  assert.deepEqual([...PASSPORT_STATUSES], ["incomplete", "ready", "approved", "rejected", "revoked"]);
});

test("a part counts only when the server recorded its verdict", () => {
  assert.deepEqual(passportParts(complete()), ALL);
  assert.deepEqual(passportParts(complete({ nervixpayCheckedAt: null })), { ...ALL, nervixpay: false });
  assert.deepEqual(passportParts(complete({ websiteVerifiedAt: null })), { ...ALL, website: false });
  assert.deepEqual(passportParts(complete({ websiteMethod: null })), { ...ALL, website: false });
  assert.deepEqual(passportParts(complete({ offerListingId: null })), { ...ALL, offer: false });
  assert.deepEqual(passportParts(complete({ offerCheckedAt: null })), { ...ALL, offer: false });
});

test("incomplete and ready follow the parts; approved that loses a part is revoked", () => {
  assert.equal(statusAfterParts("incomplete", ALL), "ready");
  assert.equal(statusAfterParts("incomplete", NONE), "incomplete");
  assert.equal(statusAfterParts("ready", ALL), "ready");
  assert.equal(statusAfterParts("ready", { ...ALL, offer: false }), "incomplete");
  assert.equal(statusAfterParts("approved", ALL), "approved");
  assert.equal(statusAfterParts("approved", { ...ALL, website: false }), "revoked");
});

test("revoked goes back to the queue (ready) only when every part passes again; never straight to approved", () => {
  assert.equal(statusAfterParts("revoked", NONE), "revoked");
  assert.equal(statusAfterParts("revoked", ALL), "ready");
});

test("rejected is resubmitted only by the owner's own check, and only when complete", () => {
  assert.equal(statusAfterParts("rejected", ALL), "rejected");
  assert.equal(statusAfterParts("rejected", ALL, { resubmit: true }), "ready");
  assert.equal(statusAfterParts("rejected", NONE, { resubmit: true }), "rejected");
  assert.equal(statusAfterParts("rejected", ALL, { resubmit: true, allowResubmit: false }), "rejected");
});

test("an unknown status fails closed", () => {
  assert.throws(() => statusAfterParts("approved_by_me", ALL), /unknown passport status/);
});

const review = (p, extra = {}) => ({ adminId: "usr_admin", now: NOW, version: passportVersion(p), ...extra });

test("only ready moves to approved, and approval needs every part and a decider", () => {
  const ready = complete({ status: "ready" });
  assert.deepEqual(approvePatch(ready, review(ready)), { status: "approved", decidedBy: "usr_admin", decidedAt: T, rejectReason: null });
  for (const status of ["incomplete", "approved", "rejected", "revoked"]) throwsCode(() => approvePatch(complete({ status }), review(complete({ status }))), "not_ready");
  const unchecked = complete({ status: "ready", websiteVerifiedAt: null });
  throwsCode(() => approvePatch(unchecked, review(unchecked)), "not_ready");
  assert.throws(() => approvePatch(ready, review(ready, { adminId: "" })), /decider/);
});

test("only ready can be rejected, with a plain-text reason", () => {
  const ready = complete({ status: "ready" });
  assert.deepEqual(rejectPatch(ready, review(ready, { reason: "  Website is a parked page " })),
    { status: "rejected", decidedBy: "usr_admin", decidedAt: T, rejectReason: "Website is a parked page", rejectedVersion: passportVersion(ready) });
  throwsCode(() => rejectPatch(complete({ status: "approved" }), review(complete({ status: "approved" }), { reason: "x" })), "not_ready");
  throwsCode(() => rejectPatch(ready, review(ready, { reason: "" })), "invalid_reason");
  throwsCode(() => rejectPatch(ready, review(ready, { reason: "<b>no</b>" })), "invalid_reason");
  throwsCode(() => rejectPatch(ready, review(ready, { reason: "x".repeat(501) })), "invalid_reason");
});

test("a decision is bound to the version the admin reviewed: any part input changed since then refuses it", () => {
  const ready = complete({ status: "ready" });
  const reviewed = passportVersion(ready);
  assert.match(reviewed, /^[0-9a-f]{64}$/);
  for (const change of [{ nervixpayMerchantId: "demo_b" }, { websiteOrigin: "https://other.example.com" }, { websiteToken: "b".repeat(32) }, { offerListingId: "off_2" }]) {
    const swapped = complete({ status: "ready", ...change });
    assert.notEqual(passportVersion(swapped), reviewed, Object.keys(change)[0]);
    throwsCode(() => approvePatch(swapped, review(ready)), "review_stale");
    throwsCode(() => rejectPatch(swapped, review(ready, { reason: "x" })), "review_stale");
  }
  assert.equal(passportVersion(complete({ status: "ready", lastCheckedAt: T })), reviewed, "a re-check with the same inputs keeps the version");
  for (const version of [undefined, null, "", 42]) {
    throwsCode(() => approvePatch(ready, review(ready, { version })), "version_required");
    throwsCode(() => rejectPatch(ready, review(ready, { version, reason: "x" })), "version_required");
  }
});

test("suspension revokes an approved or queued passport and leaves the others", () => {
  assert.equal(statusAfterSuspension("approved"), "revoked");
  assert.equal(statusAfterSuspension("ready"), "revoked");
  for (const s of ["incomplete", "rejected", "revoked"]) assert.equal(statusAfterSuspension(s), s);
});

test("an edit applies only whitelisted part fields and recomputes the status; a forged status is dropped", () => {
  const approved = complete({ status: "approved", decidedBy: "usr_admin", decidedAt: T });
  const patch = editPatch(approved, { websiteOrigin: "https://other.example.com", websiteToken: "b".repeat(32), websiteMethod: null, websiteVerifiedAt: null, status: "approved", decidedBy: "usr_me" });
  assert.equal(patch.status, "revoked");
  assert.equal(patch.decidedBy, undefined);
  assert.equal(patch.websiteOrigin, "https://other.example.com");
  assert.equal(editPatch(complete({ status: "incomplete" }), {}).status, "ready");
});

test("changing a part input of an approved passport sends it back through review, even when the new part passes", () => {
  const approved = complete({ status: "approved", decidedBy: "usr_admin", decidedAt: T });
  assert.equal(editPatch(approved, { nervixpayMerchantId: "demo_other", nervixpayCheckedAt: T }).status, "revoked");
  assert.equal(editPatch(approved, { offerListingId: "off_2", offerCheckedAt: T }).status, "revoked");
  assert.equal(editPatch(approved, { nervixpayMerchantId: "demo_a", nervixpayCheckedAt: T }).status, "approved", "re-confirming the same account keeps it");
});

test("every revocation records its cause, and leaving revoked clears it", () => {
  const approved = complete({ status: "approved", decidedBy: "usr_admin", decidedAt: T });
  assert.equal(editPatch(approved, { nervixpayMerchantId: "demo_other", nervixpayCheckedAt: T }).revokeCause, "owner_edit");
  assert.equal(editPatch(approved, { offerCheckedAt: null }, { cause: "offer_withdrawn" }).revokeCause, "offer_withdrawn");
  const failed = applyChecks(approved, { inputs: approved, results: { nervixpay: { ok: true }, website: { ok: false }, offer: { ok: true } }, now: NOW });
  assert.equal(failed.patch.revokeCause, "check_failed");
  assert.deepEqual(suspensionPatch(approved), { status: "revoked", revokeCause: "suspension" });
  assert.deepEqual(suspensionPatch(complete({ status: "ready" })), { status: "revoked", revokeCause: "suspension" });
  assert.equal(suspensionPatch(complete({ status: "incomplete" })), null);
  const revoked = complete({ status: "revoked", revokeCause: "owner_edit" });
  const back = applyChecks(revoked, { inputs: revoked, results: { nervixpay: { ok: true }, website: { ok: true, method: "dns_txt" }, offer: { ok: true } }, now: NOW });
  assert.deepEqual([back.patch.status, back.patch.revokeCause], ["ready", null]);
  assert.equal(passportView(revoked, { forOwner: true }).revokeCause, "owner_edit");
  assert.equal(passportView(revoked, { forOwner: false }).revokeCause, "owner_edit");
});

test("leaving rejected for ready clears the old decision", () => {
  const rejected = complete({ status: "rejected", decidedBy: "usr_admin", decidedAt: T, rejectReason: "no" });
  const { patch } = applyChecks(rejected, { inputs: rejected, results: { nervixpay: { ok: true }, website: { ok: true, method: "meta_tag" }, offer: { ok: true } }, now: NOW, resubmit: true });
  assert.deepEqual([patch.status, patch.decidedBy, patch.decidedAt, patch.rejectReason], ["ready", null, null, null]);
});

const PASSING = Object.freeze({ nervixpay: { ok: true }, website: { ok: true, method: "meta_tag" }, offer: { ok: true } });
const HOUR = 3_600_000;

test("a rejection holds: the same inputs go back to the queue only after the cooldown; changed inputs at once", () => {
  const ready = complete({ status: "ready" });
  const rejected = { ...ready, ...rejectPatch(ready, review(ready, { reason: "Parked domain" })) };
  const opts = { cooldownMs: 24 * HOUR };
  assert.equal(mayResubmit(rejected, { ...opts, now: NOW + HOUR }), false);
  assert.equal(mayResubmit(rejected, { ...opts, now: NOW + 24 * HOUR }), true, "after the cooldown");
  const fixed = { ...rejected, websiteOrigin: "https://fixed.example.com", websiteToken: "b".repeat(32) };
  assert.equal(mayResubmit(fixed, { ...opts, now: NOW + HOUR }), true, "a changed part input");
  assert.equal(mayResubmit(ready, { ...opts, now: NOW }), true, "only a rejection is held");

  const same = applyChecks(rejected, { inputs: rejected, results: PASSING, now: NOW + HOUR, resubmit: true, ...opts });
  assert.deepEqual([same.patch.status, same.patch.rejectReason], ["rejected", undefined], "unchanged: stays rejected, reason kept");
  const changed = applyChecks(fixed, { inputs: fixed, results: PASSING, now: NOW + HOUR, resubmit: true, ...opts });
  assert.deepEqual([changed.patch.status, changed.patch.rejectReason, changed.patch.rejectedVersion], ["ready", null, null]);
});

test("applyChecks records each part's verdict, sets the timestamps and makes the passport ready", () => {
  const current = complete({ status: "incomplete", nervixpayCheckedAt: null, websiteVerifiedAt: null, websiteMethod: null, offerCheckedAt: null });
  const { patch, checks } = applyChecks(current, {
    inputs: current,
    results: { nervixpay: { ok: true, detail: { adapter: "demo" } }, website: { ok: true, method: "meta_tag" }, offer: { ok: true } },
    now: NOW,
  });
  assert.deepEqual(patch, { nervixpayCheckedAt: T, websiteVerifiedAt: T, websiteMethod: "meta_tag", offerCheckedAt: T, lastCheckedAt: T, status: "ready" });
  assert.deepEqual(checks.map((c) => [c.kind, c.result]), [["nervixpay", "pass"], ["website", "pass"], ["offer", "pass"]]);
  assert.deepEqual(checks[0].detail, { adapter: "demo" });
});

test("a failed re-check of an approved passport revokes it and clears that part", () => {
  const approved = complete({ status: "approved", decidedBy: "usr_admin", decidedAt: T });
  const { patch, checks } = applyChecks(approved, {
    inputs: approved,
    results: { nervixpay: { ok: true }, website: { ok: false, detail: { reason: "token_mismatch" } }, offer: { ok: true } },
    now: NOW,
  });
  assert.equal(patch.status, "revoked");
  assert.equal(patch.websiteVerifiedAt, null);
  assert.equal(patch.websiteMethod, null);
  assert.deepEqual(checks[1], { kind: "website", result: "fail", detail: { reason: "token_mismatch" } });
});

test("a part with no input fails as missing", () => {
  const empty = emptyPassport({ merchantId: "mer_a", ownerId: "usr_a", websiteToken: TOKEN });
  const { patch, checks } = applyChecks(empty, { inputs: empty, results: {}, now: NOW });
  assert.equal(patch.status, "incomplete");
  assert.deepEqual(checks.map((c) => [c.result, c.detail.reason]), [["fail", "missing"], ["fail", "missing"], ["fail", "missing"]]);
});

test("checks run against inputs that changed meanwhile are refused (no stale verdicts)", () => {
  const current = complete({ status: "ready" });
  for (const field of ["nervixpayMerchantId", "websiteOrigin", "websiteToken", "offerListingId"]) {
    throwsCode(() => applyChecks(current, { inputs: { ...current, [field]: "changed" }, results: {}, now: NOW }), "passport_changed");
  }
});

test("input cleaners: NervixPay id, listing id, reject reason", () => {
  assert.equal(cleanNervixpayId(" demo_acme "), "demo_acme");
  for (const bad of [undefined, null, "", "a b", "x".repeat(65), "../x", 42, { id: "demo_a" }]) throwsCode(() => cleanNervixpayId(bad), "invalid_nervixpay_id");
  assert.equal(cleanListingId("off_1"), "off_1");
  for (const bad of [undefined, "", "a/b", "x".repeat(65)]) throwsCode(() => cleanListingId(bad), "invalid_listing_id");
  assert.equal(cleanRejectReason(" ok "), "ok");
});

test("the owner's view carries the token and instructions; the admin view never carries the token", () => {
  const p = complete({ status: "ready" });
  const owner = passportView(p, { forOwner: true });
  assert.equal(owner.websiteToken, TOKEN);
  assert.deepEqual(owner.parts, ALL);
  assert.deepEqual(owner.instructions, websiteInstructions("https://shop.example.com", TOKEN));
  const admin = passportView(p, { forOwner: false });
  assert.equal(admin.websiteToken, undefined);
  assert.equal(admin.instructions, undefined);
  assert.equal(admin.ownerId, undefined);
  assert.equal(admin.version, passportVersion(p), "the admin view carries the version a decision sends back");
});

test("website instructions name the DNS TXT record and the meta tag", () => {
  assert.deepEqual(websiteInstructions("https://shop.example.com", TOKEN), {
    dnsTxt: { name: "_nervix.shop.example.com", value: `nervix-verify=${TOKEN}` },
    metaTag: `<meta name="nervix-verify" content="${TOKEN}">`,
  });
  assert.equal(websiteInstructions(null, TOKEN), null);
});

test("website tokens are random 32-hex strings", () => {
  const a = newWebsiteToken();
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.notEqual(a, newWebsiteToken());
});
