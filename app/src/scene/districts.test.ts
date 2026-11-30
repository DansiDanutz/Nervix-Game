// Run from app/: node --test src/scene/districts.test.ts (Node type stripping, no deps)
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DEFAULT_DISTRICT, DEFAULT_DISTRICT_ID, DISTRICTS, isDefaultDistrict, resolveDistrict, type DistrictTable } from "./districts.ts";
import { STREET_SPAWN } from "./slice.ts";

interface Spec {
  id: string;
  aliases: { id: string; scope: string }[];
  spawn: { runtime: readonly number[]; yaw: number };
}

const readSpec = (rel: string): Spec => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8")) as Spec;
const CANONICAL = readSpec("../../../shared/contracts/districts/nervix_city_district_01.json");
const ANNEX = readSpec("../../../shared/contracts/districts/__fixtures__/test_annex.json");
const SPAWN_TOLERANCE = 1e-6;

const params = (query: string) => new URLSearchParams(query);
const presenceAlias = (spec: Spec) => spec.aliases.filter((a) => a.scope === "presence").map((a) => a.id);

/** What adding a district means: one table row built from its spec. No resolver change. */
const entryFromSpec = (spec: Spec) => Object.freeze({
  presence: presenceAlias(spec)[0],
  base: `/districts/${spec.id}/`,
  spawn: Object.freeze({ x: spec.spawn.runtime[0], z: spec.spawn.runtime[2], yaw: spec.spawn.yaw }),
});

test("no ?district= resolves the default district with no notice", () => {
  const r = resolveDistrict(params(""));
  assert.equal(r.district, DEFAULT_DISTRICT);
  assert.equal(r.notice, null);
  assert.equal(r.district.id, "nervix_city_district_01");
  assert.equal(r.district.base, "/slice/");
  assert.equal(r.district.presence, "central-plaza");
});

test("the default id resolves the default district with no notice", () => {
  const r = resolveDistrict(params(`district=${DEFAULT_DISTRICT_ID}`));
  assert.equal(r.district, DEFAULT_DISTRICT);
  assert.equal(r.notice, null);
});

test("malformed ids fall back to the default district with a notice, never a throw", () => {
  for (const bad of ["", "../etc", "Central", "-lead", "a b", "x/y", "%2e%2e", "_x"]) {
    const r = resolveDistrict(params(`district=${encodeURIComponent(bad)}`));
    assert.equal(r.district, DEFAULT_DISTRICT, bad);
    assert.match(r.notice ?? "", /not a valid district id/, bad);
  }
});

test("a well-formed but unknown id falls back to the default district with a notice", () => {
  const r = resolveDistrict(params("district=no_such_district"));
  assert.equal(r.district, DEFAULT_DISTRICT);
  assert.match(r.notice ?? "", /Unknown district "no_such_district"/);
  assert.match(r.notice ?? "", /nervix_city_district_01/);
});

test("the presence alias is not a district id", () => {
  const r = resolveDistrict(params("district=central-plaza"));
  assert.equal(r.district, DEFAULT_DISTRICT);
  assert.match(r.notice ?? "", /Unknown district/);
});

test("a second district resolves through an injected table with no resolver change (test_annex fixture)", () => {
  const table: DistrictTable = Object.freeze({ ...DISTRICTS, [ANNEX.id]: entryFromSpec(ANNEX) });
  const r = resolveDistrict(params("district=test_annex"), table);
  assert.equal(r.notice, null);
  assert.deepEqual(r.district, { id: "test_annex", presence: "test-annex", base: "/districts/test_annex/", spawn: { x: 19, z: 0.6, yaw: 1.570796 } });
  assert.ok(Object.isFrozen(r.district));
  assert.equal(isDefaultDistrict(r.district), false);
  assert.equal(resolveDistrict(params(""), table).district, DEFAULT_DISTRICT, "the default stays the default");
  assert.equal(resolveDistrict(params("district=test_annex")).district, DEFAULT_DISTRICT, "absent from the shipped table");
});

test("the district table is frozen", () => {
  assert.ok(Object.isFrozen(DISTRICTS));
  assert.ok(Object.isFrozen(DEFAULT_DISTRICT));
  assert.ok(Object.isFrozen(DEFAULT_DISTRICT.spawn));
  assert.equal(isDefaultDistrict(DEFAULT_DISTRICT), true);
});

test("drift: the default district constant is the canonical spec (id, presence alias, spawn)", () => {
  assert.equal(DEFAULT_DISTRICT_ID, CANONICAL.id);
  assert.deepEqual([DEFAULT_DISTRICT.presence], presenceAlias(CANONICAL));
  const { x, z, yaw } = DEFAULT_DISTRICT.spawn;
  const want = [CANONICAL.spawn.runtime[0], CANONICAL.spawn.runtime[2], CANONICAL.spawn.yaw];
  [x, z, yaw ?? NaN].forEach((got, i) => assert.ok(Math.abs(got - want[i]) <= SPAWN_TOLERANCE, `spawn[${i}] ${got} != ${want[i]}`));
});

test("the default district spawn is exactly STREET_SPAWN, so the first frame is unchanged", () => {
  assert.deepEqual(DEFAULT_DISTRICT.spawn, STREET_SPAWN);
});

// Mirrors NOT_SPECS in shared/contracts/districts/district-registry.mjs (the app does not import shared code).
const NOT_SPECS = new Set(["district.schema.json", "known-drift.json"]);
const SPEC_DIR = new URL("../../../shared/contracts/districts/", import.meta.url);

test("every shipped district spec has an app table row with its presence alias, and no extra rows", () => {
  const specs = readdirSync(SPEC_DIR)
    .filter((name) => name.endsWith(".json") && !NOT_SPECS.has(name))
    .map((name) => readSpec(`../../../shared/contracts/districts/${name}`));
  assert.deepEqual(Object.keys(DISTRICTS).sort(), specs.map((s) => s.id).sort(), "app table ids match the spec dir");
  for (const spec of specs) {
    assert.deepEqual([DISTRICTS[spec.id].presence], presenceAlias(spec), `${spec.id} presence alias`);
    assert.match(DISTRICTS[spec.id].base, /^\/.*\/$/, `${spec.id} base folder`);
  }
});
