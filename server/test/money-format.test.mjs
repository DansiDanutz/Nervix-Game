/**
 * Money for display: integer minor units to the house wording ("39.99 EUR"),
 * with integer arithmetic only, and no price at all when the currency's
 * decimals are not known.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { CURRENCY_EXPONENTS, currencyCode, formatMinorUnits, formatPrice } from "../src/money-format.mjs";

const HOUSE_MINOR_DIGITS = 2;

test("minor units are shown as major units with the currency's decimals", () => {
  assert.equal(formatPrice(350, "EUR"), "3.50 EUR");
  assert.equal(formatPrice(3999, "EUR"), "39.99 EUR");
  assert.equal(formatPrice(5, "EUR"), "0.05 EUR");
  assert.equal(formatPrice(0, "EUR"), "0.00 EUR");
  assert.equal(formatPrice(100, "USD"), "1.00 USD");
  assert.equal(formatPrice(123456, "RON"), "1234.56 RON");
});

test("the currency code is shown in upper case, as the client's price labels do", () => {
  assert.equal(formatPrice(450, "eur"), "4.50 EUR");
  assert.equal(formatPrice(450, " ron "), "4.50 RON");
});

test("the largest safe amount keeps every digit: no float division", () => {
  assert.equal(formatPrice(Number.MAX_SAFE_INTEGER, "EUR"), "90071992547409.91 EUR");
  assert.equal(formatPrice(Number.MAX_SAFE_INTEGER - 1, "EUR"), "90071992547409.90 EUR");
});

test("formatMinorUnits follows the exponent it is given", () => {
  assert.equal(formatMinorUnits(1234, 0), "1234");
  assert.equal(formatMinorUnits(1234, 2), "12.34");
  assert.equal(formatMinorUnits(1234, 3), "1.234");
  assert.equal(formatMinorUnits(5, 3), "0.005");
  assert.equal(formatMinorUnits(0, 0), "0");
});

test("formatMinorUnits refuses an exponent that is not a small whole number", () => {
  for (const exponent of [-1, 1.5, 5, Number.NaN, "2", null, undefined]) {
    assert.equal(formatMinorUnits(1234, exponent), null, String(exponent));
  }
});

test("an amount that is not a non-negative safe integer has no price", () => {
  for (const amount of [3.5, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, "350", null, undefined, {}]) {
    assert.equal(formatPrice(amount, "EUR"), null, String(amount));
  }
});

test("a currency whose decimals are not known has no price", () => {
  for (const currency of ["JPY", "KWD", "USDC", "XYZ", "LEI", "€", "", "EURO", null, undefined, 978, {}]) {
    assert.equal(formatPrice(500, currency), null, String(currency));
  }
});

test("currencyCode is the listed code in upper case, or null", () => {
  assert.equal(currencyCode("eur"), "EUR");
  assert.equal(currencyCode(" RON "), "RON");
  for (const currency of ["JPY", "XYZ", "", null, undefined, 978, "constructor"]) assert.equal(currencyCode(currency), null, String(currency));
});

test("object keys that are not currencies are not currencies", () => {
  for (const currency of ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"]) {
    assert.equal(formatPrice(500, currency), null, currency);
    assert.equal(formatPrice(500, currency.toUpperCase()), null, currency);
  }
});

test("only currencies stored as the house stores them are listed (100 minor units per major)", () => {
  const listed = Object.entries(CURRENCY_EXPONENTS);
  assert.ok(listed.length > 0);
  for (const [code, exponent] of listed) {
    assert.match(code, /^[A-Z]{3}$/);
    assert.equal(exponent, HOUSE_MINOR_DIGITS, `${code}: the client stores two decimals for every currency`);
  }
  assert.ok(Object.isFrozen(CURRENCY_EXPONENTS));
});
