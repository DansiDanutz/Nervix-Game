import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { DEFAULT_DISTRICT_ID, NOT_SPECS, createRegistry, isSpecFile, loadRegistry } from "./district-registry.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const SCHEMA = join(HERE, "district.schema.json");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const CANONICAL = readJson(join(HERE, "nervix_city_district_01.json"));
const ANNEX = readJson(join(HERE, "__fixtures__", "test_annex.json"));
const entry = (spec, file = `${spec.id}.json`, errors = []) => ({ file, spec, errors });

test("isSpecFile keeps district specs and drops the schema, the drift list and non-JSON files", () => {
  assert.equal(isSpecFile("nervix_city_district_01.json"), true);
  for (const name of NOT_SPECS) assert.equal(isSpecFile(name), false);
  assert.equal(isSpecFile("district-registry.mjs"), false);
  assert.equal(isSpecFile("__fixtures__"), false);
});

test("the live spec dir holds exactly the default district", () => {
  const registry = loadRegistry(HERE, SCHEMA);
  assert.deepEqual(registry.errors, []);
  assert.deepEqual(registry.ids, [DEFAULT_DISTRICT_ID]);
  assert.equal(registry.defaultId, DEFAULT_DISTRICT_ID);
});

test("a second district loads beside the default with no code change (exit check)", () => {
  const registry = loadRegistry(HERE, SCHEMA, [join(HERE, "__fixtures__", "test_annex.json")]);
  assert.deepEqual(registry.errors, []);
  assert.deepEqual(registry.ids, [DEFAULT_DISTRICT_ID, "test_annex"]);
  assert.equal(registry.get("test_annex").label, ANNEX.label);
});

test("get returns undefined for an unknown id", () => {
  const registry = createRegistry([entry(CANONICAL)]);
  assert.equal(registry.get("nope"), undefined);
  assert.equal(registry.byPresenceName("nope"), undefined);
});

test("byPresenceName resolves the district id or its presence alias, and nothing else", () => {
  const registry = createRegistry([entry(CANONICAL), entry(ANNEX)]);
  assert.equal(registry.byPresenceName("central-plaza").id, DEFAULT_DISTRICT_ID);
  assert.equal(registry.byPresenceName(DEFAULT_DISTRICT_ID).id, DEFAULT_DISTRICT_ID);
  assert.equal(registry.byPresenceName("test-annex").id, "test_annex");
  assert.equal(registry.byPresenceName("merchant-quarter"), undefined, "a plots alias is not a presence name");
  assert.equal(registry.presenceNameOf(DEFAULT_DISTRICT_ID), "central-plaza");
});

test("a spec with its own errors is left out and reported", () => {
  const registry = createRegistry([entry(CANONICAL), entry(ANNEX, "test_annex.json", ["$.version: bad"])]);
  assert.deepEqual(registry.ids, [DEFAULT_DISTRICT_ID]);
  assert.equal(registry.get("test_annex"), undefined);
  assert.deepEqual(registry.errors, ["test_annex.json: $.version: bad"]);
});

test("an unsupported schema version is refused, not migrated", () => {
  const dir = mkdtempSync(join(tmpdir(), "district-registry-"));
  writeFileSync(join(dir, "test_annex.json"), JSON.stringify({ ...ANNEX, version: 2 }));
  const registry = loadRegistry(dir, SCHEMA);
  assert.deepEqual(registry.ids, []);
  assert.match(registry.errors.join("\n"), /test_annex\.json: \$\.version/);
});

test("a file name that is not <id>.json is refused", () => {
  const registry = createRegistry([entry(CANONICAL), entry(ANNEX, "annex.json")]);
  assert.deepEqual(registry.ids, [DEFAULT_DISTRICT_ID]);
  assert.deepEqual(registry.errors, ["annex.json: the file name must be test_annex.json"]);
});

test("a cross-spec clash leaves the later claimant out", () => {
  const clash = { ...ANNEX, aliases: ANNEX.aliases.map((a) => (a.scope === "presence" ? { ...a, id: "central-plaza" } : a)) };
  const registry = createRegistry([entry(CANONICAL), entry(clash)]);
  assert.deepEqual(registry.ids, [DEFAULT_DISTRICT_ID]);
  assert.match(registry.errors.join("\n"), /^test_annex\.json: alias id central-plaza is already used by nervix_city_district_01\.json$/m);
});

test("the registry is frozen", () => {
  const registry = createRegistry([entry(CANONICAL)]);
  assert.equal(Object.isFrozen(registry), true);
  assert.equal(Object.isFrozen(registry.ids), true);
});

test("schema-invalid content such as null is reported, not thrown, and the default still loads", () => {
  const registry = createRegistry([entry(CANONICAL), { file: "bad.json", spec: null, errors: ["the spec must be an object"] }]);
  assert.deepEqual(registry.ids, [DEFAULT_DISTRICT_ID]);
  assert.ok(registry.errors.some((e) => e.startsWith("bad.json: ")));
});
