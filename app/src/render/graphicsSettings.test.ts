// Run from app/: node --test src/render/graphicsSettings.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { GRAPHICS_SETTINGS_KEY, createGraphicsSettingsStore, loadQualityOverride, parseQualityOverride, saveQualityOverride } from "./graphicsSettings.ts";

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}
const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("quota"); } };

test("a missing, junk or blocked store reads as auto", () => {
  assert.equal(loadQualityOverride(null), "auto");
  assert.equal(loadQualityOverride(memory()), "auto");
  assert.equal(loadQualityOverride(memory({ [GRAPHICS_SETTINGS_KEY]: "{not json" })), "auto");
  assert.equal(loadQualityOverride(memory({ [GRAPHICS_SETTINGS_KEY]: JSON.stringify({ quality: "epic" }) })), "auto");
  assert.equal(loadQualityOverride(throwing), "auto");
});

test("a saved override round-trips; a refusing store reports false", () => {
  const s = memory();
  assert.equal(saveQualityOverride(s, "medium"), true);
  assert.equal(loadQualityOverride(s), "medium");
  assert.equal(saveQualityOverride(throwing, "low"), false);
  assert.equal(saveQualityOverride(null, "low"), false);
});

test("the store notifies subscribers and keeps the value even when storage refuses", () => {
  const store = createGraphicsSettingsStore(throwing);
  let calls = 0;
  const off = store.subscribe(() => calls++);
  store.set("high");
  assert.equal(store.get(), "high");
  assert.equal(calls, 1);
  off();
  store.set("low");
  assert.equal(calls, 1);
});

test("override parsing accepts tiers and auto, everything else is auto", () => {
  assert.equal(parseQualityOverride("high"), "high");
  assert.equal(parseQualityOverride("auto"), "auto");
  assert.equal(parseQualityOverride("epic"), "auto");
  assert.equal(parseQualityOverride(null), "auto");
});
