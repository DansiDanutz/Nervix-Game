/**
 * A2: scripts/check-world.mjs and the district spec validator it runs first.
 * Fixture GLBs and manifests are built here in a temp dir; no binary fixture is committed.
 *
 * Run: node --test scripts/*.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { checkWorld, glbStats, parseGlb } from "./check-world.mjs";
import { specConsistency, validateSchema } from "../shared/contracts/districts/district-spec.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SPEC_PATH = join(ROOT, "shared/contracts/districts/nervix_city_district_01.json");
const SCHEMA_PATH = join(ROOT, "shared/contracts/districts/district.schema.json");
const CLI = join(ROOT, "scripts/check-world.mjs");
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const spec = readJson(SPEC_PATH);
const schema = readJson(SCHEMA_PATH);
const clone = (v) => structuredClone(v);

// ---- fixtures -------------------------------------------------------------------------

/** A GLB: 12-byte header, a JSON chunk and an optional zero BIN chunk to reach a size. */
function makeGlb({ meshes = 2, materials = 2, prims = 1, tris = 10, binBytes = 0 } = {}) {
  const accessors = [];
  const meshList = Array.from({ length: meshes }, () => ({
    primitives: Array.from({ length: prims }, () => {
      accessors.push({ count: tris * 3, type: "SCALAR", componentType: 5125 });
      const indices = accessors.length - 1;
      accessors.push({ count: tris * 3, type: "VEC3", componentType: 5126 });
      return { attributes: { POSITION: accessors.length - 1 }, indices, material: 0 };
    }),
  }));
  const json = { asset: { version: "2.0" }, meshes: meshList, materials: Array.from({ length: materials }, (_, i) => ({ name: `m${i}` })), accessors };
  const text = Buffer.from(JSON.stringify(json));
  const jsonChunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const bin = Buffer.alloc(binBytes - (binBytes % 4));
  const chunks = [chunk(jsonChunk, 0x4e4f534a), ...(bin.length ? [chunk(bin, 0x004e4942)] : [])];
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([header, body]);
}

function chunk(data, type) {
  const head = Buffer.alloc(8);
  head.writeUInt32LE(data.length, 0);
  head.writeUInt32LE(type, 4);
  return Buffer.concat([head, data]);
}

const xz = (p) => ({ x: p[0], z: p[2] });

/** A manifest whose runtime layout is exactly the spec, and its asset files in a temp dir. */
function fixture({ glb = makeGlb(), mutate = () => {}, knownDrift } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "check-world-"));
  const file = spec.budgets.glb.file;
  writeFileSync(join(dir, file), glb);
  writeFileSync(join(dir, "other.glb"), makeGlb({ meshes: 1 }));
  const stats = glbStats(parseGlb(glb), glb.length);
  const door = spec.doors.find((d) => d.id === "test_builder_door");
  const op = spec.venues.find((v) => v.id === "openpoker");
  const manifest = {
    schema_version: 1,
    district: spec.id,
    assets: [
      { id: "other", file: "other.glb", bytes: makeGlb({ meshes: 1 }).length },
      { id: spec.budgets.glb.asset_id, file, bytes: glb.length, triangles: stats.triangles },
    ],
    runtime_layout: {
      facade_door: { ...xz(op.threshold_runtime), yaw: op.yaw },
      plaza: {
        glb: file,
        spawn: { ...xz(spec.spawn.runtime), yaw: spec.spawn.yaw },
        bounds: { ...spec.bounds.runtime },
        test_builder_door: { ...door.runtime },
        replaces_chunks: [...spec.chunks.required].reverse(),
      },
      plots: spec.plots.map((p) => ({ id: p.id, district: spec.plot_district, sizeClass: p.size_class, door: [...p.door_runtime], outward: [...p.outward_runtime], yaw: p.yaw })),
    },
  };
  mutate(manifest, dir);
  const manifestPath = join(dir, "manifest.json");
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const knownDriftPath = join(dir, "known-drift.json");
  if (knownDrift) writeFileSync(knownDriftPath, JSON.stringify(knownDrift));
  return { dir, manifestPath, opts: { specPath: SPEC_PATH, schemaPath: SCHEMA_PATH, manifestPath, knownDriftPath } };
}

const checks = (report) => report.errors.map((e) => e.check);

// ---- schema validator -----------------------------------------------------------------

test("the committed spec validates against the committed schema and is self-consistent", () => {
  assert.deepEqual(validateSchema(schema, spec), []);
  assert.deepEqual(specConsistency(spec), []);
});

test("the validator rejects a broken spec, naming each path", () => {
  const broken = clone(spec);
  delete broken.id;
  broken.version = "1";
  broken.frozen = false;
  broken.bounds.blender.x0 = "west";
  broken.plots[0].size_class = "huge";
  broken.plots[1].door_blender = [1, 2];
  broken.aliases[0].id = "Not An Id!";
  broken.surprise = true;
  const errors = validateSchema(schema, broken).join("\n");
  for (const path of ["$: missing required property id", "$.version", "$.frozen", "$.bounds.blender.x0", "$.plots[0].size_class", "$.plots[1].door_blender", "$.aliases[0].id", "$.surprise"]) {
    assert.ok(errors.includes(path), `expected an error at ${path}\n${errors}`);
  }
});

test("the validator refuses a schema keyword it does not implement", () => {
  assert.throws(() => validateSchema({ type: "object", if: { type: "object" } }, {}), /unsupported schema keyword "if"/);
});

test("the validator supports $ref, const, enum, prefixItems, uniqueItems and additionalProperties schemas", () => {
  const s = {
    $defs: { n: { type: "number", minimum: 0, exclusiveMaximum: 10 } },
    type: "object",
    additionalProperties: { $ref: "#/$defs/n" },
  };
  assert.deepEqual(validateSchema(s, { a: 1, b: 9.5 }), []);
  assert.equal(validateSchema(s, { a: 10 }).length, 1);
  assert.equal(validateSchema({ const: 3 }, 4).length, 1);
  assert.equal(validateSchema({ enum: ["a"] }, "b").length, 1);
  assert.equal(validateSchema({ type: "array", prefixItems: [{ type: "string" }], items: false }, ["a", "b"]).length, 1);
  assert.equal(validateSchema({ type: "array", uniqueItems: true }, ["a", "a"]).length, 1);
  assert.equal(validateSchema({ type: "integer" }, 1.5).length, 1);
});

test("spec consistency catches a runtime value that is not the converted Blender value", () => {
  const s = clone(spec);
  s.spawn.runtime[2] = 0.7;
  s.plots[2].yaw = 1;
  s.plots.push(clone(s.plots[0]));
  const errors = specConsistency(s).join("\n");
  assert.match(errors, /spawn\.runtime/);
  assert.match(errors, /plots\[2\]\.yaw/);
  assert.match(errors, /duplicate plot id slot-12/);
});

// ---- GLB parsing ----------------------------------------------------------------------

test("parseGlb reads the header and JSON chunk; glbStats counts meshes, materials, primitives, triangles", () => {
  const glb = makeGlb({ meshes: 3, materials: 4, prims: 2, tris: 5, binBytes: 64 });
  const stats = glbStats(parseGlb(glb), glb.length);
  assert.deepEqual(stats, { bytes: glb.length, meshes: 3, materials: 4, primitives: 6, triangles: 30 });
});

test("parseGlb rejects a file that is not a glTF 2 binary", () => {
  assert.throws(() => parseGlb(Buffer.from("not a glb at all, sorry")), /magic/);
  const glb = makeGlb();
  glb.writeUInt32LE(glb.length + 4, 8);
  assert.throws(() => parseGlb(glb), /length/);
});

// ---- check-world ----------------------------------------------------------------------

test("a manifest and GLB that match the spec pass", () => {
  const { opts } = fixture();
  assert.deepEqual(checkWorld(opts), { errors: [], warnings: [] });
});

test("a stale GLB (bytes and triangles differ from the manifest) fails", () => {
  const { opts } = fixture({ mutate: (m) => { m.assets[1].bytes += 4; m.assets[1].triangles += 1; } });
  assert.deepEqual(checks(checkWorld(opts)).sort(), ["asset.bytes", "asset.triangles"]);
});

test("a missing asset file and a wrong recorded sha256 fail", () => {
  const { opts } = fixture({ mutate: (m) => { m.assets.push({ id: "gone", file: "gone.glb", bytes: 1 }); m.assets[0].sha256 = "0".repeat(64); } });
  assert.deepEqual(checks(checkWorld(opts)).sort(), ["asset.exists", "asset.sha256"]);
});

test("a correct recorded sha256 passes", () => {
  const { opts } = fixture({ mutate: (m, dir) => { m.assets[0].sha256 = createHash("sha256").update(readFileSync(join(dir, "other.glb"))).digest("hex"); } });
  assert.deepEqual(checkWorld(opts).errors, []);
});

test("an unknown district id fails; an alias passes", () => {
  assert.deepEqual(checks(checkWorld(fixture({ mutate: (m) => { m.district = "elsewhere"; } }).opts)), ["manifest.district"]);
  assert.deepEqual(checkWorld(fixture({ mutate: (m) => { m.district = spec.aliases[0].id; } }).opts).errors, []);
});

test("spawn, bounds, doors, chunks and plots that differ from the spec each fail, with values", () => {
  const { opts } = fixture({
    mutate: (m) => {
      const r = m.runtime_layout;
      r.plaza.spawn.x += 0.01;
      r.plaza.bounds.maxX = 40;
      r.plaza.test_builder_door.yaw = 0;
      r.plaza.glb = "old.glb";
      r.plaza.replaces_chunks.pop();
      r.facade_door.z = -9.6;
      r.plots[3].door[2] = 10.5;
      r.plots[4].sizeClass = "large";
      r.plots[5].district = "nowhere";
      r.plots.pop();
    },
  });
  const report = checkWorld(opts);
  assert.deepEqual(checks(report).sort(), [
    "manifest.facade_door", "manifest.plaza.bounds", "manifest.plaza.glb", "manifest.plaza.replaces_chunks", "manifest.plaza.spawn",
    "manifest.plaza.test_builder_door", "manifest.plots.ids", "manifest.plots.slot-15", "manifest.plots.slot-16", "manifest.plots.slot-17",
  ]);
  const spawn = report.errors.find((e) => e.check === "manifest.plaza.spawn");
  assert.match(spawn.message, /19\.01/);
  assert.match(spawn.message, /19/);
});

test("a value within the float tolerance passes", () => {
  const { opts } = fixture({ mutate: (m) => { m.runtime_layout.plaza.spawn.yaw = Math.PI / 2; } });
  assert.deepEqual(checkWorld(opts).errors, []);
});

test("a GLB over the spec budgets fails on bytes, meshes, materials and primitives", () => {
  const g = spec.budgets.glb;
  const glb = makeGlb({ meshes: g.meshes_below, materials: g.materials_below + 1, prims: 2, tris: 1, binBytes: g.bytes_below });
  assert.deepEqual(checks(checkWorld(fixture({ glb }).opts)).sort(), ["glb.bytes", "glb.materials", "glb.meshes", "glb.primitives"]);
});

test("a corrupt GLB fails with a readable message", () => {
  const { opts } = fixture({ mutate: (m, dir) => { writeFileSync(join(dir, "other.glb"), Buffer.from("garbage!garbage!")); m.assets[0].bytes = 16; } });
  const report = checkWorld(opts);
  assert.deepEqual(checks(report), ["glb.parse"]);
  assert.match(report.errors[0].message, /other\.glb/);
});

test("a listed known drift is a warning while it reproduces", () => {
  const knownDrift = { contract: "known-drift", version: 1, entries: [{ check: "manifest.district", observed: "elsewhere", expected: spec.id, finding: "M6" }] };
  const report = checkWorld(fixture({ knownDrift, mutate: (m) => { m.district = "elsewhere"; } }).opts);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.warnings.map((w) => [w.check, w.finding]), [["manifest.district", "M6"]]);
});

test("a known drift that no longer reproduces fails (ratchet)", () => {
  const knownDrift = { contract: "known-drift", version: 1, entries: [{ check: "manifest.district", observed: "elsewhere", expected: spec.id, finding: "M6" }] };
  const report = checkWorld(fixture({ knownDrift }).opts);
  assert.deepEqual(checks(report), ["known-drift.fixed"]);
  assert.match(report.errors[0].message, /M6/);
});

test("a known drift whose observed value changed is still an error", () => {
  const knownDrift = { contract: "known-drift", version: 1, entries: [{ check: "manifest.district", observed: "elsewhere", expected: spec.id, finding: "M6" }] };
  const report = checkWorld(fixture({ knownDrift, mutate: (m) => { m.district = "somewhere-else"; } }).opts);
  assert.deepEqual(checks(report).sort(), ["known-drift.fixed", "manifest.district"]);
});

test("the CLI prints every mismatch and exits 1; it exits 0 when clean", () => {
  const bad = fixture({ mutate: (m) => { m.district = "elsewhere"; m.runtime_layout.plaza.spawn.x = 0; } });
  const args = (f) => [CLI, "--spec", SPEC_PATH, "--manifest", f.manifestPath, "--known-drift", f.opts.knownDriftPath];
  let failed;
  try {
    execFileSync(process.execPath, args(bad), { encoding: "utf8", stdio: "pipe" });
  } catch (err) {
    failed = err;
  }
  assert.ok(failed, "CLI must exit non-zero");
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /manifest\.district/);
  assert.match(failed.stderr, /manifest\.plaza\.spawn/);
  const out = execFileSync(process.execPath, args(fixture()), { encoding: "utf8" });
  assert.match(out, /check-world: OK/);
});

test("the committed world (spec, manifest, GLBs, known drift) passes", () => {
  const report = checkWorld({});
  assert.deepEqual(report.errors, []);
});
