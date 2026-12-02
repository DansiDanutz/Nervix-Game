import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ACCESS_TIERS, HERO_CAST, SHOWCASE_SCENES, WORLD_HIGHLIGHTS } from "./accessGateContent.ts";

const PUBLIC_DIR = new URL("../../public/", import.meta.url);
const BODIES = JSON.parse(readFileSync(new URL("../../../shared/contracts/avatar-bodies.json", import.meta.url), "utf8")) as {
  bodies: { id: string; kit: string }[];
};

test("every landing showcase scene and hero portrait exists in app/public/showcase/", () => {
  for (const s of SHOWCASE_SCENES) {
    assert.ok(s.image.startsWith("/showcase/"), s.id);
    assert.ok(existsSync(new URL(s.image.slice(1), PUBLIC_DIR)), `missing ${s.image}`);
    assert.ok(s.alt.length > 20, `${s.id} has descriptive alt text`);
    assert.ok(Object.isFrozen(s));
  }
  for (const h of HERO_CAST) {
    assert.ok(h.image.startsWith("/showcase/"), h.id);
    assert.ok(existsSync(new URL(h.image.slice(1), PUBLIC_DIR)), `missing ${h.image}`);
    assert.ok(h.alt.length > 20, `${h.id} has descriptive alt text`);
    assert.ok(Object.isFrozen(h));
  }
});

test("HERO_CAST showcases every sculpted AV2 hero in shared/contracts/avatar-bodies.json", () => {
  const av2Ids = BODIES.bodies.filter((b) => b.kit === "av2").map((b) => b.id).sort();
  const castIds = HERO_CAST.map((h) => h.id).sort();
  assert.deepEqual(castIds, av2Ids);
});

test("ACCESS_TIERS and WORLD_HIGHLIGHTS are frozen and complete", () => {
  assert.deepEqual(ACCESS_TIERS.map((t) => t.id), ["explore", "browse", "build"]);
  assert.ok(Object.isFrozen(ACCESS_TIERS));
  assert.ok(Object.isFrozen(WORLD_HIGHLIGHTS) && WORLD_HIGHLIGHTS.length === 3);
});
