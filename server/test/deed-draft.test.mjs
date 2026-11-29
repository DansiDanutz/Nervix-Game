/** The Deed wizard's draft input (M4): whitelisted and bounded, never repaired. */
import test from "node:test";
import assert from "node:assert/strict";

import { validateDraft, checkDraftIdentity, cleanBusinessName } from "../src/deed.mjs";

test("keeps name, slug and the house profile fields; drops everything else", () => {
  const draft = validateDraft({ name: "  Corner   Shop ", slug: "Corner-Shop", welcome: "Hi", decor: { theme: "cafe" }, stage: "open", published: true, ownerId: "usr_x" });
  assert.deepEqual(draft, { name: "Corner Shop", slug: "corner-shop", profile: { welcome: "Hi", decor: { theme: "cafe" } } });
  assert.ok(Object.isFrozen(draft));
});

test("refuses bad names and an empty draft", () => {
  for (const name of ["x", "a".repeat(61), "<i>", "bell\u0007name", 7]) assert.throws(() => validateDraft({ name }), (e) => e.name === "HouseProfileError", String(name));
  assert.throws(() => validateDraft({ stage: "open" }), /nothing to save/);
  assert.throws(() => validateDraft(null), /nothing to save/);
  assert.throws(() => validateDraft({ slug: "no" }), (e) => e.code === "invalid_slug");
  assert.throws(() => validateDraft({ decor: { theme: "castle" } }), /decor.theme/);
});

test("the name and address are the merchant's until approval, then locked to what the admin approved (R9)", () => {
  const pending = { verified: false };
  const verified = { verified: true };
  assert.equal(checkDraftIdentity(validateDraft({ name: "New Name", slug: "new-name" }), pending), true);
  assert.equal(checkDraftIdentity(validateDraft({ welcome: "Hi" }), verified), true);
  for (const body of [{ name: "New Name" }, { slug: "new-name" }]) {
    assert.throws(() => checkDraftIdentity(validateDraft(body), verified), (e) => e.code === "name_locked" && e.status === 409);
  }
});

test("B4 an unchanged name or address is not a change, and the refusal names the locked name", () => {
  const verified = { verified: true, name: "Walker Lamp Works" };
  const house = { slug: "walker-lamp-works" };
  assert.equal(checkDraftIdentity(validateDraft({ name: "Walker  Lamp Works", slug: "walker-lamp-works", welcome: "Hi" }), verified, house), true);
  assert.throws(() => checkDraftIdentity(validateDraft({ name: "Mara Walker" }), verified, house), (e) => e.code === "name_locked"
    && e.message === "Your shop name is locked to your verified business name: Walker Lamp Works. Contact support to change it."
    && e.detail.lockedName === "Walker Lamp Works");
  assert.throws(() => checkDraftIdentity(validateDraft({ slug: "other" }), verified, house), (e) => e.code === "name_locked");
});

test("B4 the business name is cleaned like the shop name, with its own error code", () => {
  assert.equal(cleanBusinessName("  Walker   Lamp Works "), "Walker Lamp Works");
  for (const raw of ["x", "a".repeat(61), "<i>", "bell\u0007name", 7, null]) {
    assert.throws(() => cleanBusinessName(raw), (e) => e.code === "invalid_business_name" && e.status === 400, String(raw));
  }
});
