import test from "node:test";
import assert from "node:assert/strict";
import type { OwnerPassport, Passport, PassportCheck } from "../net/api/passport.ts";
import {
  DNS_DELAY_HINT, loadErrorView, EDIT_AFTER_APPROVAL_WARNING, STEPS, dnsHostShort, canRunCheck, editNeedsConfirm, isStaleReview, offerPriceLabel, overallView, refusalMessage, rejectReasonError, stepView, websiteFailureText,
} from "./passportModel.ts";

const BASE: Passport = Object.freeze({
  merchantId: "mer_1", status: "incomplete", parts: { nervixpay: false, website: false, offer: false },
  nervixpayMerchantId: null, nervixpayCheckedAt: null, websiteOrigin: null, websiteMethod: null, websiteVerifiedAt: null,
  offerListingId: null, offerCheckedAt: null, decidedBy: null, decidedAt: null, rejectReason: null, revokeCause: null, lastCheckedAt: null,
  websiteToken: null, instructions: null,
});
const passport = (patch: Partial<Passport> = {}): Passport => Object.freeze({ ...BASE, ...patch });
const owner = (p: Passport, checks: PassportCheck[] = [], offers: OwnerPassport["offers"] = []): OwnerPassport =>
  Object.freeze({ merchantId: "mer_1", passport: p, checks, offers });
const check = (kind: PassportCheck["kind"], result: PassportCheck["result"], detail: PassportCheck["detail"] = null): PassportCheck =>
  Object.freeze({ kind, result, detail, at: "2026-11-29T10:00:00.000Z" });
const coded = (code: string) => Object.assign(new Error("server message"), { code });

test("the three steps are in plan order", () => {
  assert.deepEqual(STEPS, ["nervixpay", "website", "offer"]);
});

test("overallView: incomplete, ready (waiting for approval), approved, rejected with its reason, revoked", () => {
  assert.deepEqual([overallView(passport()).label, overallView(passport()).tone], ["Incomplete", "todo"]);
  const ready = overallView(passport({ status: "ready" }));
  assert.equal(ready.label, "Ready · waiting for approval");
  assert.equal(ready.tone, "waiting");
  const approved = overallView(passport({ status: "approved", decidedAt: "2026-11-29T11:00:00.000Z" }));
  assert.deepEqual([approved.label, approved.tone], ["Approved", "done"]);
  assert.match(approved.detail, /Nov 29, 2026/);
  const rejected = overallView(passport({ status: "rejected", rejectReason: "Parked domain", decidedAt: "2026-11-29T11:00:00.000Z" }));
  assert.deepEqual([rejected.label, rejected.tone], ["Rejected", "ended"]);
  assert.match(rejected.detail, /Parked domain/);
  assert.equal(overallView(passport({ status: "revoked" })).label, "Revoked");
});

test("a revoked passport says why: the owner's own change, a failed check, a withdrawn offer or a suspension", () => {
  const detail = (revokeCause: Passport["revokeCause"]) => overallView(passport({ status: "revoked", revokeCause })).detail;
  assert.match(detail("owner_edit"), /You changed a part after approval/);
  assert.match(detail("check_failed"), /no longer passes its check/);
  assert.match(detail("offer_withdrawn"), /offer listing no longer qualifies/);
  assert.match(detail("suspension"), /suspended/);
  assert.match(detail(null), /no longer passes its check/);
});

test("editing an approved passport needs a confirmation that names the cost", () => {
  assert.equal(editNeedsConfirm(passport({ status: "approved", decidedAt: "2026-11-29T11:00:00.000Z" })), true);
  for (const status of ["incomplete", "ready", "rejected", "revoked"] as const) assert.equal(editNeedsConfirm(passport({ status })), false, status);
  assert.match(EDIT_AFTER_APPROVAL_WARNING, /back for review/);
  assert.match(EDIT_AFTER_APPROVAL_WARNING, /cannot open until an admin approves it again/);
});

test("stepView: done from the server's parts, failed from the latest failed check, else to do", () => {
  const p = passport({
    nervixpayMerchantId: "demo_shop", nervixpayCheckedAt: "x", parts: { nervixpay: true, website: false, offer: false },
    websiteOrigin: "https://shop.example.com", websiteToken: "t".repeat(32),
  });
  const checks = [check("website", "fail", { reason: "not_verified", dnsTxt: "dns_txt_not_found", metaTag: "dns_failed" }), check("website", "pass", { method: "dns_txt" })];
  const o = owner(p, checks);
  assert.deepEqual([stepView(o, "nervixpay").state, stepView(o, "nervixpay").detail], ["done", "Connected: demo_shop"]);
  const site = stepView(o, "website");
  assert.equal(site.state, "failed", "the newest website check wins");
  assert.match(site.detail, /No DNS TXT record/);
  assert.equal(stepView(o, "offer").state, "todo");
});

test("stepView never shows done for a part the server has not confirmed, whatever a check row says", () => {
  const p = passport({ websiteOrigin: "https://shop.example.com" });
  assert.equal(stepView(owner(p, [check("website", "pass", { method: "dns_txt" })]), "website").state, "todo");
});

test("stepView names the verified method and the chosen offer", () => {
  const p = passport({
    parts: { nervixpay: true, website: true, offer: true }, websiteOrigin: "https://shop.example.com", websiteMethod: "meta_tag",
    websiteVerifiedAt: "x", offerListingId: "off_1", offerCheckedAt: "x", nervixpayMerchantId: "demo_shop", nervixpayCheckedAt: "x",
  });
  const o = owner(p, [], [{ id: "off_1", name: "Widget", priceMinor: 750, currency: "EUR", eligible: true, reason: null }]);
  assert.equal(stepView(o, "website").detail, "Verified by the homepage meta tag: https://shop.example.com");
  assert.equal(stepView(o, "offer").detail, "Widget · 7.50 EUR");
});

test("a failed step without its input is still to do (nothing was set yet)", () => {
  assert.equal(stepView(owner(passport(), [check("offer", "fail", { reason: "missing" })]), "offer").state, "todo");
});

test("websiteFailureText explains each probe's reason", () => {
  assert.match(websiteFailureText({ dnsTxt: "token_mismatch", metaTag: "token_mismatch" }), /different token/);
  assert.match(websiteFailureText({ dnsTxt: "dns_failed", metaTag: "private_address" }), /private/);
  assert.match(websiteFailureText({ dnsTxt: "timeout", metaTag: "timeout" }), /time/);
  assert.equal(websiteFailureText(null), "The website check failed.");
});

test("canRunCheck once any part input is set; never while approved or ready with nothing to fix", () => {
  assert.equal(canRunCheck(passport()), false);
  assert.equal(canRunCheck(passport({ websiteOrigin: "https://shop.example.com" })), true);
  assert.equal(canRunCheck(passport({ status: "approved", websiteOrigin: "https://shop.example.com", decidedAt: "x" })), false);
});

test("offerPriceLabel formats minor units", () => {
  assert.equal(offerPriceLabel({ priceMinor: 750, currency: "EUR" }), "7.50 EUR");
  assert.equal(offerPriceLabel({ priceMinor: 3999, currency: "USDC" }), "39.99 USDC");
});

test("refusalMessage maps server codes to plain words, else the server message", () => {
  assert.match(refusalMessage(coded("nervixpay_not_found")), /No NervixPay account/);
  assert.match(refusalMessage(coded("nervixpay_in_use")), /another merchant/);
  assert.match(refusalMessage(coded("review_stale")), /changed since you opened the queue/);
  assert.match(refusalMessage(coded("unchanged_since_rejection")), /Nothing changed since the rejection/);
  assert.equal(isStaleReview(coded("review_stale")), true);
  assert.equal(isStaleReview(coded("not_ready")), false);
  assert.match(refusalMessage(coded("invalid_origin")), /https:\/\//);
  assert.match(refusalMessage(coded("offer_not_eligible")), /listing/);
  assert.match(refusalMessage(coded("cap_reached")), /minute/);
  assert.match(refusalMessage(coded("not_merchant")), /merchant record/);
  assert.match(refusalMessage(coded("demo_disabled")), /public demo/);
  assert.equal(refusalMessage(coded("something_new")), "server message");
  assert.equal(refusalMessage("nope"), "Something went wrong.");
});

test("rejectReasonError mirrors the server's rule for the admin's reason (the server checks it again)", () => {
  assert.equal(rejectReasonError("Parked domain"), null);
  assert.match(rejectReasonError("   ") ?? "", /reason/);
  assert.match(rejectReasonError("<b>no</b>") ?? "", /plain text/);
  assert.match(rejectReasonError("x".repeat(501)) ?? "", /500/);
});

test("the DNS host as most providers want it: the part before the domain, which they add themselves", () => {
  assert.equal(dnsHostShort("_nervix.example.com"), "_nervix");
  assert.equal(dnsHostShort("_nervix.shop.example.com"), "_nervix.shop");
  assert.equal(dnsHostShort("_nervix.a.b.example.com"), "_nervix.a.b");
  assert.equal(dnsHostShort("weird"), "weird");
  assert.match(DNS_DELAY_HINT, /up to an hour/);
});

test("a load that cannot succeed by retrying offers the next step instead of Retry", () => {
  const none = loadErrorView(coded("not_merchant"));
  assert.deepEqual([none.retry, none.membership], [false, true]);
  assert.match(none.message, /Become a merchant member to start a passport/);
  const level = loadErrorView(coded("insufficient_level"));
  assert.deepEqual([level.retry, level.membership], [false, true]);
  assert.match(level.message, /merchant membership and a finished profile/);
  const flaky = loadErrorView(new Error("network down"));
  assert.deepEqual([flaky.retry, flaky.membership, flaky.message], [true, false, "network down"]);
});
