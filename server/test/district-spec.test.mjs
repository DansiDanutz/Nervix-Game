/**
 * A1 drift test: the server side of the district spec (no Postgres). The spec
 * (shared/contracts/districts/<id>.json) is the source of truth; until phase C the
 * migrations, the seed and the presence clamps keep their own copies, and this binds
 * each one to the spec by reading the SQL text and importing the pure modules.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { CONTRACT_PLACE_IDS, DEFAULT_PLACE, DEFAULT_PLACE_BOUNDS } from "../src/presence-places.mjs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const spec = JSON.parse(read("../../shared/contracts/districts/nervix_city_district_01.json"));
const migration = (name) => read(`../db/migrations/${name}`);
const aliasesFor = (scope) => spec.aliases.filter((a) => a.scope === scope).map((a) => a.id);

test("migration 017 seeds the spec's plot district as a districts row", () => {
  const m = /INSERT INTO districts \(id, name, slot_count\) VALUES\s*\('([^']+)'/.exec(migration("017_plots.sql"));
  assert.ok(m, "017 inserts districts");
  assert.equal(m[1], spec.plot_district);
  assert.deepEqual(aliasesFor("plots"), [spec.plot_district]);
});

test("migration 025 seeds exactly the spec street plots, in the spec's plot district", () => {
  const sql = migration("025_merchant_onboarding.sql");
  const insert = /SELECT id, '([^']+)', 'merchant_house', \d+\s+FROM unnest\(ARRAY\[([^\]]+)\]\)/.exec(sql);
  assert.ok(insert, "025 inserts the street plots");
  const ids = (list) => [...list.matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.equal(insert[1], spec.plot_district);
  assert.deepEqual(ids(insert[2]), spec.plots.map((p) => p.id));
  const street = /UPDATE plots SET street = \(id = ANY \(ARRAY\[([^\]]+)\]\)\)/.exec(sql);
  assert.ok(street, "025 marks the street plots");
  assert.deepEqual(ids(street[1]), spec.plots.map((p) => p.id));
});

test("the demo seed's presence district row is the spec's presence alias", () => {
  const seed = read("../seed/demo-merchants.mjs");
  assert.ok(seed.includes(`('${aliasesFor("presence")[0]}', `), "demo seed inserts the presence district");
  assert.equal(aliasesFor("presence").length, 1);
});

test("every spec place id is a contract place id; the district's place is the default place", () => {
  const used = [spec.place_id, ...spec.doors.map((d) => d.place_id), ...spec.venues.map((v) => v.place_id)];
  assert.deepEqual(used.filter((id) => !CONTRACT_PLACE_IDS.includes(id)), []);
  assert.equal(spec.place_id, DEFAULT_PLACE);
});

test("the server plaza clamp contains the spec runtime bounds (it is deliberately looser)", () => {
  const clamp = DEFAULT_PLACE_BOUNDS[spec.place_id];
  const b = spec.bounds.runtime;
  assert.ok(clamp.minX <= b.minX && clamp.maxX >= b.maxX, `x ${clamp.minX}..${clamp.maxX} covers ${b.minX}..${b.maxX}`);
  assert.ok(clamp.minZ <= b.minZ && clamp.maxZ >= b.maxZ, `z ${clamp.minZ}..${clamp.maxZ} covers ${b.minZ}..${b.maxZ}`);
});
