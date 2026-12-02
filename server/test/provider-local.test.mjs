/**
 * The offline merchant assistant (localProvider): deterministic, grounded on
 * the merchant's approved knowledge and own catalogue, and null when it does
 * not know. Pure unit tests: no database, no network.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { localProvider } from "../src/provider.mjs";
import { buildContext } from "../src/agent.mjs";

const config = Object.freeze({ name: "Mira", tone: "warm", languages: ["en", "ro"], allowed_actions: [] });

const product = (name, unitAmountMinor, currency = "EUR", fulfillment = "pickup") =>
  ({ sku: name.toLowerCase().replace(/\W+/g, "_"), name, unitAmountMinor, currency, fulfillment, active: true });
const fact = (id, content) => ({ id, kind: "faq", content, approved: true });

/** The context the route builds: approved knowledge and active products only. */
const contextOf = ({ knowledge = [], catalog = [] } = {}) => buildContext({ config, knowledge, catalog });
const ask = (context, message) => localProvider.complete({ context, message });

// --- 1. Prices are worded from minor units ---------------------------------

test("a price is worded in major units, not minor units", () => {
  const context = contextOf({ catalog: [product("Coffee", 350)] });
  assert.equal(ask(context, "coffee"), "Coffee is 3.50 EUR, pickup.");
});

test("prices keep their cents and their own currency", () => {
  const context = contextOf({ catalog: [product("Kit", 3999, "EUR", "digital"), product("Sticker", 5, "USD"), product("Poster", 120000, "RON", "delivery")] });
  assert.equal(ask(context, "kit"), "Kit is 39.99 EUR, digital.");
  assert.equal(ask(context, "sticker"), "Sticker is 0.05 USD, pickup.");
  assert.equal(ask(context, "poster"), "Poster is 1200.00 RON, delivery.");
});

test("a product in a currency with unknown decimals is named without a price", () => {
  const context = contextOf({ catalog: [product("Lantern", 50000, "JPY"), product("Token", 700, "USDC"), product("Charm", 250, "")] });
  for (const [question, name] of [["lantern", "Lantern"], ["token", "Token"], ["charm", "Charm"]]) {
    const reply = ask(context, question);
    assert.equal(reply, `${name} is in the catalogue, but I can't state its price reliably.`);
    assert.doesNotMatch(reply, /\d/, "no amount is stated");
  }
});

test("a product whose amount is not whole minor units is named without a price", () => {
  const context = contextOf({ catalog: [product("Ribbon", 3.5), product("Thread", -100), product("Needle", "350")] });
  for (const question of ["ribbon", "thread", "needle"]) assert.doesNotMatch(ask(context, question), /\d/);
});

test("a fulfilment mode the ledger does not know is left out of the reply", () => {
  const context = contextOf({ catalog: [{ ...product("Coffee", 350), fulfillment: undefined }, product("Cake", 500, "EUR", "by owl <b>")] });
  assert.equal(ask(context, "coffee"), "Coffee is 3.50 EUR.");
  assert.equal(ask(context, "cake"), "Cake is 5.00 EUR.");
});
