import test from "node:test";
import assert from "node:assert/strict";
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, checkDisplayName, nameMessage, refusalFromError, suggestedName } from "./displayName.ts";

test("a printable name of 2 to 40 characters is accepted and cleaned", () => {
  assert.deepEqual(checkDisplayName("  Ana   Maria "), { ok: true, name: "Ana Maria" });
  assert.deepEqual(checkDisplayName("Zoë O'Neil (B&B)"), { ok: true, name: "Zoë O'Neil (B&B)" });
  assert.equal(DISPLAY_NAME_MIN, 2);
  assert.equal(DISPLAY_NAME_MAX, 40);
});

test("too short or too long names are refused for length", () => {
  assert.deepEqual(checkDisplayName("A"), { ok: false, reason: "length" });
  assert.deepEqual(checkDisplayName("   "), { ok: false, reason: "length" });
  assert.deepEqual(checkDisplayName("x".repeat(41)), { ok: false, reason: "length" });
});

test("names must start with a letter or digit and use only the allowed punctuation", () => {
  assert.deepEqual(checkDisplayName("-dash"), { ok: false, reason: "characters" });
  assert.deepEqual(checkDisplayName("semi;colon"), { ok: false, reason: "characters" });
  assert.deepEqual(checkDisplayName("emoji 🙂"), { ok: false, reason: "characters" });
});

test("reserved labels and id-shaped names are refused, however they are spelled", () => {
  for (const name of ["Guest", "G.u.e.s.t", "admin", "Nervix Team", "usr_123", "prop_9", "You"]) {
    assert.deepEqual(checkDisplayName(name), { ok: false, reason: "reserved" }, name);
  }
});

test("every refusal has a friendly message, and an accepted name has none", () => {
  for (const reason of ["length", "characters", "reserved", "moderated"] as const) assert.match(nameMessage(reason), /\w/);
  assert.equal(nameMessage(null), "");
});

test("the server's 400 refusal reason is read from its message", () => {
  assert.equal(refusalFromError({ status: 400, code: "invalid_display_name", message: "display name refused: moderated" }), "moderated");
  assert.equal(refusalFromError({ status: 400, code: "invalid_display_name", message: "odd" }), "characters");
  assert.equal(refusalFromError({ status: 500, code: "error", message: "boom" }), null);
  assert.equal(refusalFromError(new Error("network")), null);
});

test("the suggestion is the current name only when it would pass and is not the neutral default", () => {
  assert.equal(suggestedName("Ana"), "Ana");
  assert.equal(suggestedName("Traveler"), "");
  assert.equal(suggestedName("usr_pub_1"), "");
  assert.equal(suggestedName(null), "");
});

test("the client check agrees with the server policy on every structural case", async () => {
  const server = (await import("../../../server/src/display-name.mjs")) as {
    validateDisplayName: (raw: string) => { ok: boolean; name?: string; reason?: string };
  };
  const samples = [
    "Ana", "  Ana   Maria ", "A", "x".repeat(40), "x".repeat(41), "-dash", "semi;colon", "Zoë O'Neil (B&B)",
    "Guest", "G.u.e.s.t", "admin", "Nervix Team", "usr_123", "mer_shop", "You", "42", "Ünïcödé",
  ];
  for (const raw of samples) assert.deepEqual({ ...checkDisplayName(raw) }, { ...server.validateDisplayName(raw) }, raw);
});
