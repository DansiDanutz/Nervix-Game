/**
 * C5 appearance data, pure parts: the preset contract matches the K1 kit,
 * input validation, the default preset, and the fixture presets.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PRESET_IDS, DEFAULT_PRESET, BODY_IDS, DEFAULT_BODY, AvatarError, isPresetId, isBodyId, parseAvatarInput, avatarView } from "../src/avatar.mjs";
import { AVATARS } from "../seed/fixtures/avatars.mjs";
import { USERS } from "../seed/fixtures/users.mjs";

const json = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const CONTRACT = json("../../shared/contracts/avatar-presets.json");
const KIT = json("../../app/public/kits/k1/manifest.json");

test("the contract lists exactly the K1 kit presets, in kit order", () => {
  assert.deepEqual(CONTRACT.presets.map((p) => p.id), KIT.presets.map((p) => p.id));
  assert.deepEqual([...PRESET_IDS], KIT.presets.map((p) => p.id));
  for (const id of ["burgundy", "linen", "traveller", "sage"]) assert.ok(PRESET_IDS.includes(id), id);
});

test("contract palettes, labels and parts equal the kit's", () => {
  const kit = new Map(KIT.presets.map((p) => [p.id, p]));
  for (const p of CONTRACT.presets) {
    const k = kit.get(p.id);
    assert.equal(p.label, k.label, p.id);
    assert.deepEqual(p.palette, k.palette, p.id);
    assert.deepEqual(p.parts, k.parts, p.id);
  }
});

test("the preset ids are frozen and the default is a contract preset", () => {
  assert.ok(Object.isFrozen(PRESET_IDS));
  assert.equal(DEFAULT_PRESET, "teal");
  assert.ok(isPresetId(DEFAULT_PRESET));
});

test("isPresetId accepts contract ids only", () => {
  assert.equal(isPresetId("sage"), true);
  for (const bad of ["SAGE", "purple", "", null, undefined, 3, {}, ["sage"], "teal "]) assert.equal(isPresetId(bad), false, String(bad));
});

test("parseAvatarInput returns a frozen { preset } for a valid body", () => {
  const out = parseAvatarInput({ preset: "linen" });
  assert.deepEqual(out, { preset: "linen" });
  assert.ok(Object.isFrozen(out));
});

test("parseAvatarInput ignores a client userId: identity is never read from the body", () => {
  assert.deepEqual(parseAvatarInput({ preset: "sage", userId: "usr_openplayers" }), { preset: "sage" });
});

test("parseAvatarInput rejects missing, unknown and non-string presets with AvatarError", () => {
  for (const body of [undefined, null, {}, { preset: "purple" }, { preset: 1 }, { preset: "" }, { preset: ["teal"] }, "teal"]) {
    assert.throws(() => parseAvatarInput(body), (e) => e instanceof AvatarError && e.name === "invalid_avatar", JSON.stringify(body));
  }
});

test("parseAvatarInput rejects raw colours: players store a preset id, never a palette", () => {
  assert.throws(() => parseAvatarInput({ preset: "teal", palette: { tunic: "#ff0000" } }), AvatarError);
});

test("avatarView reports the stored preset, or the default when there is no row", () => {
  assert.deepEqual(avatarView(null), { preset: DEFAULT_PRESET, body: DEFAULT_BODY, source: "default" });
  assert.deepEqual(avatarView({ preset: "burgundy" }), { preset: "burgundy", body: DEFAULT_BODY, source: "saved" });
  // A stored id that left the contract falls back instead of leaking an unknown id.
  assert.deepEqual(avatarView({ preset: "retired" }), { preset: DEFAULT_PRESET, body: DEFAULT_BODY, source: "default" });
});

test("every fixture user has a distinct contract preset", () => {
  const users = USERS.map(([id]) => id);
  assert.deepEqual(Object.keys(AVATARS).sort(), [...users].sort());
  const presets = Object.values(AVATARS);
  for (const p of presets) assert.ok(isPresetId(p), p);
  assert.equal(new Set(presets).size, presets.length);
  assert.ok(Object.isFrozen(AVATARS));
});

/* ---- AV2 hero bodies (shared/contracts/avatar-bodies.json) ---------------------------- */
const BODIES = json("../../shared/contracts/avatar-bodies.json");
const AV2 = json("../../app/public/kits/av2/manifest.json");

test("the body ids are the contract's, frozen, and the default is the A15 Traveler hero body", () => {
  assert.deepEqual([...BODY_IDS], BODIES.bodies.map((b) => b.id));
  assert.ok(Object.isFrozen(BODY_IDS));
  assert.equal(DEFAULT_BODY, "a15_traveler");
  assert.equal(BODIES.default, DEFAULT_BODY);
  assert.ok(BODY_IDS.includes("a13_merchant") && BODY_IDS.includes("a15_traveler") && BODY_IDS.includes("k1"));
});

test("every hero body in the contract is an AV2 kit hero (the client can draw it)", () => {
  const heroes = BODIES.bodies.filter((b) => b.kit === "av2").map((b) => b.id);
  assert.deepEqual(heroes, AV2.heroes.map((h) => h.id));
});

test("isBodyId accepts contract ids only: never a path, URL or a differently cased id", () => {
  for (const id of BODY_IDS) assert.equal(isBodyId(id), true, id);
  for (const bad of ["a99", "A13_MERCHANT", "", null, undefined, 1, {}, ["k1"], "../kits/av2/a13_merchant.glb", "https://evil.example/x.glb", "toString", "__proto__"]) {
    assert.equal(isBodyId(bad), false, String(bad));
  }
});

test("parseAvatarInput accepts a hero body next to the preset and returns it frozen", () => {
  const out = parseAvatarInput({ preset: "burgundy", body: "a13_merchant" });
  assert.deepEqual(out, { preset: "burgundy", body: "a13_merchant" });
  assert.ok(Object.isFrozen(out));
  assert.deepEqual(parseAvatarInput({ preset: "teal", body: "k1" }), { preset: "teal", body: "k1" });
});

test("parseAvatarInput without a body leaves the stored body alone (an older client saves only the preset)", () => {
  assert.deepEqual(parseAvatarInput({ preset: "teal" }), { preset: "teal" });
  assert.equal("body" in parseAvatarInput({ preset: "teal" }), false);
});

test("parseAvatarInput rejects an unknown, forged or non-string body with AvatarError", () => {
  for (const body of ["a99", "", null, 7, "A15_TRAVELER", "../a13.glb", "https://evil.example/x.glb", { id: "a13_merchant" }]) {
    assert.throws(() => parseAvatarInput({ preset: "teal", body }), (e) => e instanceof AvatarError && e.name === "invalid_avatar", JSON.stringify(body));
  }
  assert.throws(() => parseAvatarInput({ body: "a13_merchant" }), AvatarError, "the preset is still required");
});

test("avatarView reports the stored body, and the default hero body for a missing or retired one", () => {
  assert.deepEqual(avatarView({ preset: "sage", body: "a13_merchant" }), { preset: "sage", body: "a13_merchant", source: "saved" });
  assert.deepEqual(avatarView({ preset: "sage", body: null }), { preset: "sage", body: DEFAULT_BODY, source: "saved" });
  assert.deepEqual(avatarView({ preset: "sage", body: "retired_hero" }), { preset: "sage", body: DEFAULT_BODY, source: "saved" });
  assert.ok(Object.isFrozen(avatarView({ preset: "sage", body: "a15_traveler" })));
});
