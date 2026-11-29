import test from "node:test";
import assert from "node:assert/strict";
import type { Call } from "./http.ts";
import { PassportShapeError, parseAdminPassports, parseDecision, parseOwnerPassport, passportEndpoints } from "./passport.ts";

type Rec = [string, unknown, string | undefined];
function recorder(reply: unknown) {
  const calls: Rec[] = [];
  const call = (async (path: string, body?: unknown, method?: string) => {
    calls.push([path, body, method]);
    return reply;
  }) as Call;
  return { calls, call };
}

const TOKEN = "0123456789abcdef0123456789abcdef";
const PASSPORT = Object.freeze({
  merchantId: "mer_1", status: "incomplete", parts: { nervixpay: true, website: false, offer: false },
  nervixpayMerchantId: "demo_shop", nervixpayCheckedAt: "2026-11-29T10:00:00.000Z",
  websiteOrigin: "https://shop.example.com", websiteMethod: null, websiteVerifiedAt: null,
  offerListingId: null, offerCheckedAt: null, decidedBy: null, decidedAt: null, rejectReason: null, revokeCause: null, lastCheckedAt: null,
  websiteToken: TOKEN,
  instructions: { dnsTxt: { name: "_nervix.shop.example.com", value: `nervix-verify=${TOKEN}` }, metaTag: `<meta name="nervix-verify" content="${TOKEN}">` },
});
const VERSION = "c".repeat(64);
const QUEUE_EXTRA = Object.freeze({
  version: VERSION, merchantName: "Test Shop", nervixpayClaims: 0,
  offer: { id: "off_1", name: "Widget", priceMinor: 750, currency: "EUR", description: "A real widget", eligible: true },
});
const OWNER = Object.freeze({
  merchantId: "mer_1", passport: PASSPORT,
  checks: [{ kind: "nervixpay", result: "pass", detail: { adapter: "demo" }, at: "2026-11-29T10:00:00.000Z" }],
  offers: [{ id: "off_1", name: "Widget", priceMinor: 750, currency: "EUR", eligible: true, reason: null }],
});

test("passport endpoints keep their paths and send only a part input or a reason", async () => {
  const { calls, call } = recorder(OWNER);
  const p = passportEndpoints(call);
  await p.myPassport();
  await p.setNervixpay("mer_1", "demo_shop");
  await p.startWebsite("mer_1", "https://shop.example.com");
  await p.chooseOffer("mer_1", "off_1");
  await p.checkPassport("mer_1");
  assert.deepEqual(calls, [
    ["/me/passport", undefined, undefined],
    ["/merchants/mer_1/passport/nervixpay", { nervixpayMerchantId: "demo_shop" }, undefined],
    ["/merchants/mer_1/passport/website", { origin: "https://shop.example.com" }, undefined],
    ["/merchants/mer_1/passport/offer", { listingId: "off_1" }, undefined],
    ["/merchants/mer_1/passport/check", {}, undefined],
  ]);
});

test("admin endpoints: the ready queue; approve and reject send back the reviewed version (and a reason)", async () => {
  const { calls, call } = recorder({ status: "ready", passports: [], passport: { ...PASSPORT, websiteToken: undefined, instructions: undefined, status: "ready" } });
  const p = passportEndpoints(call);
  await p.adminQueue();
  await p.approve("mer_1", VERSION);
  await p.reject("mer_1", "Parked domain", VERSION);
  assert.deepEqual(calls, [
    ["/admin/passports?status=ready", undefined, undefined],
    ["/admin/passports/mer_1/approve", { version: VERSION }, undefined],
    ["/admin/passports/mer_1/reject", { reason: "Parked domain", version: VERSION }, undefined],
  ]);
});

test("merchant ids are path-encoded, never spliced raw", async () => {
  const { calls, call } = recorder(OWNER);
  await passportEndpoints(call).checkPassport("mer/../x");
  assert.equal(calls[0][0], "/merchants/mer%2F..%2Fx/passport/check");
});

test("parseOwnerPassport reads the server view and freezes it", () => {
  const owner = parseOwnerPassport(OWNER);
  assert.equal(owner.merchantId, "mer_1");
  assert.equal(owner.passport.status, "incomplete");
  assert.deepEqual(owner.passport.parts, { nervixpay: true, website: false, offer: false });
  assert.equal(owner.passport.websiteToken, TOKEN);
  assert.equal(owner.passport.instructions?.dnsTxt.value, `nervix-verify=${TOKEN}`);
  assert.equal(owner.offers[0].eligible, true);
  assert.equal(owner.checks[0].kind, "nervixpay");
  assert.ok(Object.isFrozen(owner) && Object.isFrozen(owner.passport) && Object.isFrozen(owner.offers));
});

test("parseOwnerPassport rejects unknown shapes instead of repairing them", () => {
  const bad = (patch: Record<string, unknown>) => () => parseOwnerPassport({ ...OWNER, ...patch });
  const badPassport = (patch: Record<string, unknown>) => bad({ passport: { ...PASSPORT, ...patch } });
  assert.throws(() => parseOwnerPassport(null), PassportShapeError);
  assert.throws(bad({ merchantId: 7 }), PassportShapeError);
  assert.throws(badPassport({ status: "approvedish" }), PassportShapeError, "an unknown status");
  assert.throws(badPassport({ parts: { nervixpay: "yes", website: false, offer: false } }), PassportShapeError);
  assert.throws(badPassport({ websiteMethod: "carrier_pigeon" }), PassportShapeError);
  assert.throws(badPassport({ instructions: { dnsTxt: "x" } }), PassportShapeError);
  assert.throws(badPassport({ merchantId: "mer_other" }), PassportShapeError, "a passport for another merchant");
  assert.throws(bad({ offers: [{ id: "off_1", name: "W", priceMinor: -1, currency: "EUR", eligible: true, reason: null }] }), PassportShapeError);
  assert.throws(bad({ offers: "none" }), PassportShapeError);
  assert.throws(bad({ checks: [{ kind: "telepathy", result: "pass", detail: null, at: null }] }), PassportShapeError);
  assert.throws(bad({ checks: [{ kind: "website", result: "maybe", detail: null, at: null }] }), PassportShapeError);
});

test("a revoked passport carries one of the server's causes", () => {
  const revoked = parseOwnerPassport({ ...OWNER, passport: { ...PASSPORT, status: "revoked", revokeCause: "owner_edit" } });
  assert.equal(revoked.passport.revokeCause, "owner_edit");
  assert.throws(() => parseOwnerPassport({ ...OWNER, passport: { ...PASSPORT, status: "revoked", revokeCause: "because" } }), PassportShapeError);
});

test("an approved or rejected passport must carry its decision fields", () => {
  assert.throws(() => parseOwnerPassport({ ...OWNER, passport: { ...PASSPORT, status: "rejected", rejectReason: null } }), PassportShapeError);
  const rejected = parseOwnerPassport({ ...OWNER, passport: { ...PASSPORT, status: "rejected", rejectReason: "Parked domain", decidedAt: "2026-11-29T11:00:00.000Z" } });
  assert.equal(rejected.passport.rejectReason, "Parked domain");
});

test("admin parsers: the queue never needs the token, and a decision is one passport", () => {
  const { websiteToken: _t, instructions: _i, ...adminView } = PASSPORT;
  const queue = parseAdminPassports({ status: "ready", passports: [{ ...adminView, status: "ready", ...QUEUE_EXTRA }] });
  assert.equal(queue.passports.length, 1);
  assert.equal(queue.passports[0].websiteToken, null);
  assert.equal(queue.passports[0].version, VERSION);
  assert.equal(queue.passports[0].merchantName, "Test Shop");
  assert.deepEqual(queue.passports[0].offer, QUEUE_EXTRA.offer);
  assert.equal(queue.passports[0].nervixpayClaims, 0);
  assert.equal(parseAdminPassports({ status: "ready", passports: [{ ...adminView, status: "ready", ...QUEUE_EXTRA, offer: null }] }).passports[0].offer, null);
  assert.throws(() => parseAdminPassports({ status: "ready", passports: [{ ...adminView, status: "ready", ...QUEUE_EXTRA, nervixpayClaims: -1 }] }), PassportShapeError);
  assert.throws(() => parseAdminPassports({ status: "ready", passports: [{ ...adminView, status: "ready" }] }), PassportShapeError, "a queue row without its version");
  assert.throws(() => parseAdminPassports({ status: "ready", passports: [{ ...adminView, status: "nope", ...QUEUE_EXTRA }] }), PassportShapeError);
  assert.throws(() => parseAdminPassports({ status: "ready" }), PassportShapeError);
  assert.equal(parseDecision({ passport: { ...adminView, status: "approved", decidedBy: "usr_admin", decidedAt: "2026-11-29T11:00:00.000Z" } }).status, "approved");
  assert.throws(() => parseDecision({}), PassportShapeError);
});

test("B4: the owner view carries the business name, and setBusinessName sends only the name", async () => {
  const { calls, call } = recorder({ ...OWNER, businessName: "Walker Lamp Works" });
  const owner = await passportEndpoints(call).setBusinessName("mer_1", "Walker Lamp Works");
  assert.equal(owner.businessName, "Walker Lamp Works");
  assert.deepEqual(calls, [["/merchants/mer_1/passport/name", { businessName: "Walker Lamp Works" }, undefined]]);
  assert.equal(parseOwnerPassport(OWNER).businessName, null, "an older server without the field");
  assert.throws(() => parseOwnerPassport({ ...OWNER, businessName: 7 }), PassportShapeError);
});
