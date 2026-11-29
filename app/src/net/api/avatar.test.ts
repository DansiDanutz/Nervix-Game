import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Call } from "./http.ts";
import { AVATAR_BODIES, AVATAR_PRESETS, DEFAULT_BODY, DEFAULT_PRESET, avatarEndpoints, isAvatarBodyId, isAvatarPresetId } from "./avatar.ts";

const load = (rel: string) => JSON.parse(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8"));
type ContractPreset = { id: string; label: string; palette: Record<string, string> };

test("AVATAR_PRESETS mirrors shared/contracts/avatar-presets.json (ids, labels, palettes)", () => {
  const contract = load("../../../../shared/contracts/avatar-presets.json") as { presets: ContractPreset[] };
  assert.deepEqual(AVATAR_PRESETS.map((p) => [p.id, p.label, p.palette]), contract.presets.map((p) => [p.id, p.label, p.palette]));
});

test("AVATAR_PRESETS ids match the K1 kit manifest presets", () => {
  const kit = load("../../../public/kits/k1/manifest.json") as { presets: { id: string }[] };
  assert.deepEqual(AVATAR_PRESETS.map((p) => p.id), kit.presets.map((p) => p.id));
});

test("presets are frozen and the default is teal", () => {
  assert.ok(Object.isFrozen(AVATAR_PRESETS));
  assert.ok(AVATAR_PRESETS.every((p) => Object.isFrozen(p) && Object.isFrozen(p.palette)));
  assert.equal(DEFAULT_PRESET, "teal");
});

test("isAvatarPresetId accepts contract ids only", () => {
  assert.equal(isAvatarPresetId("sage"), true);
  for (const bad of ["purple", "", null, 1, undefined]) assert.equal(isAvatarPresetId(bad), false);
});

test("avatar endpoints: GET /me/avatar and PUT /me/avatar with the preset only (no userId)", async () => {
  const calls: [string, unknown, string | undefined][] = [];
  const call = (async (path: string, body?: unknown, method?: string) => {
    calls.push([path, body, method]);
    return { preset: "sage", source: "saved" };
  }) as Call;
  const a = avatarEndpoints(call);
  assert.deepEqual(await a.myAvatar(), { preset: "sage", source: "saved" });
  await a.saveAvatar("linen");
  assert.deepEqual(calls, [["/me/avatar", undefined, undefined], ["/me/avatar", { preset: "linen" }, "PUT"]]);
});

test("AVATAR_BODIES mirrors shared/contracts/avatar-bodies.json (ids, labels, kits); the default is K1", () => {
  const contract = load("../../../../shared/contracts/avatar-bodies.json") as { default: string; bodies: { id: string; label: string; kit: string }[] };
  assert.deepEqual(AVATAR_BODIES.map((b) => [b.id, b.label, b.kit]), contract.bodies.map((b) => [b.id, b.label, b.kit]));
  assert.equal(DEFAULT_BODY, contract.default);
  assert.ok(Object.isFrozen(AVATAR_BODIES) && AVATAR_BODIES.every(Object.isFrozen));
});

test("isAvatarBodyId accepts contract body ids only", () => {
  assert.equal(isAvatarBodyId("a13_merchant"), true);
  for (const bad of ["a99", "", null, 1, undefined, "../a13_merchant.glb"]) assert.equal(isAvatarBodyId(bad), false);
});

test("saveAvatar sends the body next to the preset when one is chosen", async () => {
  const calls: unknown[] = [];
  const call = (async (path: string, body?: unknown, method?: string) => {
    calls.push([path, body, method]);
    return { preset: "teal", body: "a13_merchant", source: "saved" };
  }) as Call;
  await avatarEndpoints(call).saveAvatar("teal", "a13_merchant");
  assert.deepEqual(calls, [["/me/avatar", { preset: "teal", body: "a13_merchant" }, "PUT"]]);
});
