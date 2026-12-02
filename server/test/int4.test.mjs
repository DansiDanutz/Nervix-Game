/** The int4 range check, and the validators and ledger rules built on it. Pure: no database. */
import test from "node:test";
import assert from "node:assert/strict";

import { MAX_INT4, MIN_INT4, isInt4, isInt4Amount } from "../src/int4.mjs";
import { validateProduct, validateAgentConfig, MerchantError } from "../src/merchants.mjs";
import { newOffering, offeringPatch } from "../src/routes/offering-input.mjs";
import { createOrder, priceLines, TransitionError } from "../src/ledger.mjs";

const NOT_PLAIN_INTEGERS = Object.freeze([1.5, NaN, Infinity, -Infinity, "500", "", null, undefined, true, [5], {}, 5n]);
const OVER = Object.freeze([MAX_INT4 + 1, 1e15, Number.MAX_SAFE_INTEGER]);

test("isInt4 accepts exactly the int4 range and coerces nothing", () => {
  for (const ok of [MIN_INT4, -1, 0, 1, MAX_INT4]) assert.equal(isInt4(ok), true, String(ok));
  for (const bad of [MIN_INT4 - 1, ...OVER, ...NOT_PLAIN_INTEGERS]) assert.equal(isInt4(bad), false, String(bad));
  assert.equal(isInt4(5, { min: 0, max: 4 }), false);
});

test("isInt4Amount is the non-negative half", () => {
  for (const ok of [0, 1, MAX_INT4]) assert.equal(isInt4Amount(ok), true, String(ok));
  for (const bad of [-1, MIN_INT4, ...OVER, ...NOT_PLAIN_INTEGERS]) assert.equal(isInt4Amount(bad), false, String(bad));
});

test("a listing price is a non-negative int4, on add and on edit", () => {
  for (const bad of [-1, ...OVER, ...NOT_PLAIN_INTEGERS]) {
    assert.equal(newOffering({ name: "x", priceMinor: bad }, "bld_1").error, "invalid_price", String(bad));
    if (bad !== undefined) assert.equal(offeringPatch({ priceMinor: bad }).error, "invalid_price", String(bad));
  }
  assert.equal(newOffering({ name: "x", priceMinor: MAX_INT4 }, "bld_1").offering.priceMinor, MAX_INT4);
  assert.deepEqual(offeringPatch({ priceMinor: MAX_INT4 }).patch, { priceMinor: MAX_INT4 });
  assert.deepEqual(offeringPatch({}).patch, {}, "an edit that leaves the price out leaves it alone");
});

test("a product price is a non-negative int4", () => {
  for (const bad of [-1, ...OVER, ...NOT_PLAIN_INTEGERS]) {
    assert.throws(() => validateProduct({ sku: "a", name: "A", unitAmountMinor: bad }), MerchantError, String(bad));
  }
  assert.equal(validateProduct({ sku: "a", name: "A", unitAmountMinor: MAX_INT4 }).unitAmountMinor, MAX_INT4);
});

test("an agent's monthly request cap is a non-negative int4, or absent", () => {
  for (const bad of [-1, ...OVER, 1.5, NaN, Infinity, "500", true, [5]]) {
    assert.throws(() => validateAgentConfig({ name: "A", monthlyRequestCap: bad }), MerchantError, String(bad));
  }
  assert.equal(validateAgentConfig({ name: "A", monthlyRequestCap: MAX_INT4 }).monthlyRequestCap, MAX_INT4);
  assert.equal(validateAgentConfig({ name: "A" }).monthlyRequestCap, null);
  assert.equal(validateAgentConfig({ name: "A", monthlyRequestCap: null }).monthlyRequestCap, null);
});

test("an order total that passes int4 is refused when priced and when created", () => {
  const catalogue = [
    { sku: "max", name: "Max", unitAmountMinor: MAX_INT4, currency: "EUR", fulfillment: "pickup", active: true },
    { sku: "one", name: "One", unitAmountMinor: 1, currency: "EUR", fulfillment: "pickup", active: true },
  ];
  assert.throws(() => priceLines(catalogue, [{ sku: "max", quantity: 2 }]), TransitionError);
  assert.throws(() => priceLines(catalogue, [{ sku: "max", quantity: 1 }, { sku: "one", quantity: 1 }]), TransitionError, "the sum of lines counts");
  const priced = priceLines(catalogue, [{ sku: "max", quantity: 1 }]);
  const order = (items) => createOrder({ id: "ord_1", buyerId: "usr_1", merchantId: "mer_1", items, currency: "EUR", fulfillment: "pickup" });
  assert.equal(order(priced.items).totalMinor, MAX_INT4);
  assert.throws(() => order([{ sku: "max", name: "Max", unitAmountMinor: MAX_INT4, quantity: 2 }]), TransitionError);
  assert.throws(() => order([{ sku: "max", name: "Max", unitAmountMinor: MAX_INT4 + 1, quantity: 1 }]), TransitionError);
});
