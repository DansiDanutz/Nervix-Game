// M1 (T1): AdsPanel under the stricter campaign rules. Source-level wiring checks;
// the behaviour is covered by e2e/campaign-auth.spec.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const panel = readFileSync(fileURLToPath(new URL("./AdsPanel.tsx", import.meta.url)), "utf8");
const worldSession = readFileSync(fileURLToPath(new URL("../shell/useWorldSession.ts", import.meta.url)), "utf8");

test("AdsPanel never marks a campaign paid itself: pay is confirmed by the payment provider", () => {
  assert.doesNotMatch(panel, /campaignAction\([^)]*"pay"\)/);
  assert.doesNotMatch(panel, /Pay \(demo\)/);
});

test("AdsPanel sends no price: the server prices campaigns from the placement", () => {
  const create = panel.slice(panel.indexOf("api.createCampaign("), panel.indexOf("});", panel.indexOf("api.createCampaign(")));
  assert.doesNotMatch(create, /priceMinor|currency/);
});

test("a refused campaign action is shown to the user, never an unhandled rejection", () => {
  const act = panel.slice(panel.indexOf("async function act("), panel.indexOf("return (", panel.indexOf("async function act(")));
  assert.match(act, /try \{/);
  assert.match(act, /setError\(/);
});

test("the world session never asks the server for a client-chosen user id", () => {
  assert.match(worldSession, /api\.session\(\)/);
  assert.doesNotMatch(worldSession, /loadSession\(\)\.userId/);
});
