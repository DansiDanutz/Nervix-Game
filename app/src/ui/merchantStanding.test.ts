// Run from app/: node --test src/ui/merchantStanding.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { merchantStanding } from "./merchantStanding.ts";

test("NervixPay is named only when NervixPay confirmed the account", () => {
  assert.equal(merchantStanding({ merchantVerified: true, nervixpayConfirmed: true }), "Verified NervixPay merchant");
  assert.equal(merchantStanding({ merchantVerified: true, nervixpayConfirmed: false }), "Nervix World merchant");
  assert.equal(merchantStanding({ merchantVerified: true }), "Nervix World merchant", "an older server says nothing about it");
  assert.equal(merchantStanding({ merchantVerified: false, nervixpayConfirmed: false }), "Merchant not verified");
});
