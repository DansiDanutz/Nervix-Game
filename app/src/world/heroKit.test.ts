import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HERO_LOD_HYSTERESIS_M, heroById, heroClipProblem, heroClipSpeeds, heroInRange, isHeroBody, parseHeroKit } from "./heroKit.ts";

const load = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const manifest = load("../../public/kits/av2/manifest.json");
const bodies = load("../../../shared/contracts/avatar-bodies.json") as { bodies: { id: string; kit: string; label: string }[] };
const k1 = load("../../public/kits/k1/manifest.json") as { presets: { id: string }[] };
const kit = parseHeroKit(manifest);

test("parses the shipped AV2 manifest: four heroes, frozen, each with idle, walk and run", () => {
  assert.deepEqual(kit.heroes.map((h) => h.id), ["a13_merchant", "a14_cafe_keeper", "a15_traveler", "ref3_artisan"]);
  assert.equal(kit.lodDistanceM, 25);
  for (const hero of kit.heroes) {
    for (const name of ["idle", "walk", "run"]) assert.ok(hero.clips.some((c) => c.name === name), `${hero.id}.${name}`);
    assert.ok(Object.isFrozen(hero) && Object.isFrozen(hero.clips));
  }
  assert.ok(Object.isFrozen(kit) && Object.isFrozen(kit.heroes));
});

test("every hero body in the bodies contract is an AV2 hero, with the contract's label", () => {
  const heroes = bodies.bodies.filter((b) => b.kit === "av2");
  assert.deepEqual(heroes.map((b) => b.id), kit.heroes.map((h) => h.id));
  for (const b of heroes) assert.equal(heroById(kit, b.id)?.label, b.label);
});

test("each hero's K1 stand-in is a K1 preset (drawn while the hero GLB loads and beyond the LOD distance)", () => {
  for (const hero of kit.heroes) assert.ok(k1.presets.some((p) => p.id === hero.k1Preset), hero.id);
});

test("shipped heroes stay inside the web budget (<= 2.5 MB, 12-19k triangles with a modelled face) and the bytes recorded are the file's", () => {
  for (const hero of kit.heroes) {
    const bytes = readFileSync(new URL(`../../public/kits/av2/${hero.glb}`, import.meta.url)).byteLength;
    const recorded = manifest.heroes.find((h: { id: string }) => h.id === hero.id);
    assert.equal(bytes, recorded.bytes, hero.id);
    assert.ok(bytes <= 2.5 * 1024 * 1024, `${hero.id} ${bytes}`);
    assert.ok(recorded.triangles >= 12000 && recorded.triangles <= 19000, hero.id);
  }
});

test("heroClipSpeeds: the authored ground speed of walk and run (the stride the playback rate follows)", () => {
  const a13 = heroById(kit, "a13_merchant")!;
  assert.deepEqual(heroClipSpeeds(a13), { walk: 1.7782, run: 3.75 });
});

test("heroById and isHeroBody: only kit hero ids; k1 and unknown ids are not heroes", () => {
  assert.equal(heroById(kit, "a15_traveler")?.glb, "a15_traveler.glb");
  for (const id of ["k1", "", "A13_MERCHANT", "a99", "__proto__", "constructor"]) {
    assert.equal(heroById(kit, id), null, id);
    assert.equal(isHeroBody(kit, id), false, id);
  }
  assert.equal(isHeroBody(kit, "a13_merchant"), true);
});

test("parseHeroKit rejects bad manifests at the boundary", () => {
  const hero = manifest.heroes[0];
  const bad: [unknown, RegExp][] = [
    [null, /not an object/],
    [{ ...manifest, heroes: [] }, /heroes/],
    [{ ...manifest, lod_distance_m: 0 }, /lod_distance_m/],
    [{ ...manifest, lod_distance_m: "25" }, /lod_distance_m/],
    [{ ...manifest, heroes: [hero, hero] }, /duplicate/],
    [{ ...manifest, heroes: [{ ...hero, id: "Bad Id" }] }, /id/],
    [{ ...manifest, heroes: [{ ...hero, glb: "../secrets.glb" }] }, /glb/],
    [{ ...manifest, heroes: [{ ...hero, glb: "https://evil.example/x.glb" }] }, /glb/],
    [{ ...manifest, heroes: [{ ...hero, glb: "model.gltf" }] }, /glb/],
    [{ ...manifest, heroes: [{ ...hero, height_m: -1 }] }, /height_m/],
    [{ ...manifest, heroes: [{ ...hero, k1_preset: "" }] }, /k1_preset/],
    [{ ...manifest, heroes: [{ ...hero, clips: hero.clips.filter((c: { name: string }) => c.name !== "walk") }] }, /walk/],
    [{ ...manifest, heroes: [{ ...hero, clips: hero.clips.map((c: { name: string }) => (c.name === "run" ? { ...c, speed_mps: 0 } : c)) }] }, /run/],
    [{ ...manifest, heroes: [{ ...hero, clips: hero.clips.map((c: { name: string }) => (c.name === "walk" ? { ...c, speed_mps: Number.NaN } : c)) }] }, /speed_mps/],
    [{ ...manifest, heroes: [{ ...hero, clips: [...hero.clips, { name: "run", duration_s: 1, speed_mps: 9 }] }] }, /duplicate clip.*run/],
  ];
  for (const [json, rule] of bad) assert.throws(() => parseHeroKit(json), rule, JSON.stringify(json)?.slice(0, 80));
});

test("heroInRange: hero inside the LOD distance, K1 beyond it, with hysteresis so a figure on the edge never flickers", () => {
  const lod = kit.lodDistanceM;
  assert.equal(heroInRange(false, lod - 0.1, lod), true);
  assert.equal(heroInRange(false, lod + 0.1, lod), false);
  assert.equal(heroInRange(true, lod + 0.1, lod), true, "already a hero: stays one just past the edge");
  assert.equal(heroInRange(true, lod + HERO_LOD_HYSTERESIS_M + 0.1, lod), false);
  for (const bad of [Number.NaN, -1, Infinity]) assert.equal(heroInRange(true, bad, lod), false, String(bad));
});

test("heroClipProblem: the GLB must carry every manifest clip at its stated length (±1 frame), or the hero falls back to K1", () => {
  const a13 = heroById(kit, "a13_merchant")!;
  const glb = a13.clips.map((c) => ({ name: c.name, duration: c.durationS }));
  assert.equal(heroClipProblem(a13, glb), null);
  assert.equal(heroClipProblem(a13, glb.map((c) => (c.name === "idle" ? { ...c, duration: c.duration + 0.02 } : c))), null, "within one frame");
  assert.match(heroClipProblem(a13, glb.filter((c) => c.name !== "walk")) ?? "", /a13_merchant.*walk.*missing/);
  assert.match(heroClipProblem(a13, glb.map((c) => (c.name === "run" ? { ...c, name: "Run" } : c))) ?? "", /run.*missing/);
  assert.match(heroClipProblem(a13, glb.map((c) => (c.name === "run" ? { ...c, duration: 2 } : c))) ?? "", /run.*2\.000 s.*1\.0667 s/);
  assert.equal(heroClipProblem(a13, [...glb, { name: "extra", duration: 1 }]), null, "extra GLB clips are fine");
});

test("a hero's body and face share one bind pose, so the game can draw both from one skeleton", () => {
  for (const hero of kit.heroes) {
    const glb = readFileSync(new URL(`../../public/kits/av2/${hero.glb}`, import.meta.url));
    const jsonLength = glb.readUInt32LE(12);
    const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString("utf8"));
    const inverses = json.skins.map((skin: { inverseBindMatrices: number }) => {
      const accessor = json.accessors[skin.inverseBindMatrices];
      const start = 28 + jsonLength + (json.bufferViews[accessor.bufferView].byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      return glb.subarray(start, start + accessor.count * 64).toString("hex");
    });
    assert.ok(inverses.length >= 1, hero.id);
    assert.equal(new Set(inverses).size, 1, hero.id);
  }
});
