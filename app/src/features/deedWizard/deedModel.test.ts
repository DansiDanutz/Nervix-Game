import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Deed } from "../../net/api/deed.ts";
import {
  STEPS, blockerNeedsMembership, blockerNeedsPassport, blockerText, draftLocked, holdText, loadErrorView, needsMembership, plotMap,
  nameLockNotice, refusalText, shopPath, stepState,
} from "./deedModel.ts";
import { nameLockedMessage as passportLockMessage } from "../../ui/passportModel.ts";
import { nameLockedMessage } from "./deedModel.ts";

const base: Deed = Object.freeze({
  member: true,
  merchant: { id: "mer_a", name: "Shop A", status: "pending" },
  house: null,
  hold: null,
  profile: null,
  passportStatus: null,
  publishBlocker: "plot_required",
  holdTtlMinutes: 2880,
  nameLocked: false,
});
const held: Deed = Object.freeze({
  ...base,
  house: { propertyId: "prop_a", plotId: "slot-14", stage: "construction", slug: "shop-a", publishedAt: null },
  hold: { plotId: "slot-14", propertyId: "prop_a", expiresAt: "2026-12-01T10:00:00.000Z" },
  profile: { welcome: null, theme: "gallery", accent: null },
  publishBlocker: "unverified_merchant",
});

test("without a plot only the plot step is open; holding one unlocks the setup steps", () => {
  assert.deepEqual(STEPS.map((s) => stepState(base, s)), ["todo", "locked", "locked", "locked", "locked"]);
  assert.deepEqual(STEPS.map((s) => stepState(held, s)), ["done", "done", "done", "todo", "todo"]);
  const open = { ...held, house: { ...held.house!, stage: "open" as const }, profile: { ...held.profile!, welcome: "Hi" } };
  assert.deepEqual(STEPS.map((s) => stepState(open, s)), ["done", "done", "done", "done", "done"]);
  assert.equal(draftLocked(open), true);
  assert.equal(draftLocked(held), false);
});

test("the open step shows the server's blocker in plain words, and where to fix it", () => {
  assert.equal(blockerText(null), null);
  assert.equal(blockerText("unverified_merchant"), "Your Business passport must be approved first.");
  assert.equal(blockerText("hold_expired"), "Your plot hold ran out. Hold a plot again.");
  assert.equal(blockerText("something_new"), "Your shop cannot open yet.");
  assert.equal(blockerNeedsPassport("passport_required"), true);
  assert.equal(blockerNeedsMembership("insufficient_level"), true);
  assert.equal(blockerNeedsMembership("plot_required"), false);
});

test("the hold line counts down from the server's expiry", () => {
  const exp = "2026-12-01T10:00:00.000Z";
  const at = (hoursLeft: number) => Date.parse(exp) - hoursLeft * 3_600_000;
  assert.equal(holdText(exp, at(47.5)), "Held for you for 47 more hours.");
  assert.equal(holdText(exp, at(1.2)), "Held for you for 1 more hour.");
  assert.equal(holdText(exp, at(0.5)), "Held for you for less than an hour.");
  assert.equal(holdText(exp, at(-1)), "Your hold has run out.");
  assert.equal(holdText("not a date", 0), "Your hold has run out.");
});

test("refusals and load errors read as words; a member without a merchant goes to Membership", () => {
  assert.equal(refusalText({ code: "plot_held" }), "Another member holds this plot now. Choose another one.");
  assert.equal(refusalText({ code: "slug_taken" }), "Another shop uses this address. Try another.");
  assert.equal(refusalText(new Error("x")), "Something went wrong. Try again.");
  assert.equal(loadErrorView({ code: "unauthorized" }).message, "Sign in to build a shop.");
  assert.equal(needsMembership({ ...base, member: false }), true);
  assert.equal(needsMembership({ ...base, merchant: null }), true);
  assert.equal(needsMembership(base), false);
  assert.equal(shopPath("shop-a"), "/h/shop-a");
});

test("the plot map marks free, mine and taken plots inside the 0..100 box", () => {
  const plots = [{ id: "a", door: { x: 0, z: 0 } }, { id: "b", door: { x: 10, z: 5 } }, { id: "c", door: { x: 20, z: 0 } }];
  const map = plotMap(plots, [{ plotId: "b", district: "d" }], "c");
  assert.deepEqual(map.map((p) => [p.id, p.mark]), [["a", "taken"], ["b", "free"], ["c", "mine"]]);
  for (const p of map) assert.ok(p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100);
  assert.deepEqual(plotMap([], [], null), []);
});

// Source-level guards (.tsx cannot run under node --test).
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");

test("the wizard is a registered side panel that never opens by itself and sends no authority fields", () => {
  const panels = read("features", "sidePanels.tsx");
  assert.match(panels, /deedWizardPanel/);
  const wizard = read("features", "deedWizard", "DeedWizard.tsx");
  assert.match(wizard, /role="dialog"/);
  assert.match(wizard, /useEscapeLayer\(true, onClose\)/);
  assert.doesNotMatch(wizard, /stage:|publishedBy|ownerId|verified:/, "the client never sends a stage, owner or verification");
  assert.match(wizard, /blockerText\(deed\.publishBlocker\)/);
});

test("B4: a locked name says so in the wizard, from the deed before saving and from the server's refusal after", () => {
  const locked = { ...base, nameLocked: true, merchant: { id: "mer_a", name: "Walker Lamp Works", status: "verified" as const } };
  assert.equal(nameLockNotice(locked), "Your shop name is locked to your verified business name: Walker Lamp Works. Contact support to change it.");
  assert.equal(nameLockNotice(base), null);
  const refused = Object.assign(new Error("Your shop name is locked to your verified business name: X. Contact support to change it."), { code: "name_locked" });
  assert.equal(refusalText(refused), refused.message);
  assert.equal(refusalText({ code: "name_locked", lockedName: "Y" }), "Your shop name is locked to your verified business name: Y. Contact support to change it.");
});

test("B4: the wizard and the passport word the lock the same way", () => {
  assert.equal(nameLockedMessage("Shop A"), passportLockMessage("Shop A"));
});
