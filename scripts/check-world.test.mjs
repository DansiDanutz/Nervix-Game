/**
 * A2: scripts/check-world.mjs and the district spec validator it runs first.
 * Fixture GLBs and manifests are built here in a temp dir; no binary fixture is committed.
 *
 * Run: node --test scripts/*.test.mjs
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { MAX_ASSET_BYTES, checkStamp, checkWorld, glbStats, parseGlb } from "./check-world.mjs";
import { crossSpecConsistency, specConsistency, validateSchema } from "../shared/contracts/districts/district-spec.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SPEC_PATH = join(ROOT, "shared/contracts/districts/nervix_city_district_01.json");
const SCHEMA_PATH = join(ROOT, "shared/contracts/districts/district.schema.json");
const CLI = join(ROOT, "scripts/check-world.mjs");
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const spec = readJson(SPEC_PATH);
const schema = readJson(SCHEMA_PATH);
const clone = (v) => structuredClone(v);

// Every temp dir a test makes is removed when the file finishes.
const tempDirs = [];
after(() => { for (const d of tempDirs) rmSync(d, { recursive: true, force: true }); });
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "check-world-"));
  tempDirs.push(dir);
  return dir;
}

// ---- fixtures -------------------------------------------------------------------------

/** A GLB: 12-byte header, a JSON chunk and an optional zero BIN chunk to reach a size. */
function makeGlb({ meshes = 2, materials = 2, prims = 1, tris = 10, binBytes = 0, nodes, extra = {} } = {}) {
  const accessors = [];
  const meshList = Array.from({ length: meshes }, () => ({
    primitives: Array.from({ length: prims }, () => {
      accessors.push({ count: tris * 3, type: "SCALAR", componentType: 5125 });
      const indices = accessors.length - 1;
      accessors.push({ count: tris * 3, type: "VEC3", componentType: 5126 });
      return { attributes: { POSITION: accessors.length - 1 }, indices, material: 0 };
    }),
  }));
  const json = { asset: { version: "2.0" }, meshes: meshList, materials: Array.from({ length: materials }, (_, i) => ({ name: `m${i}` })), accessors, ...(nodes && { nodes }), ...extra };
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

/** A spec dir holding the given specs (each written as <id>.json); returns its dir and the first spec's path. */
function specDir(specs) {
  const dir = tempDir();
  const paths = specs.map((s) => {
    const path = join(dir, `${s.id}.json`);
    writeFileSync(path, JSON.stringify(s));
    return path;
  });
  return { dir, specPath: paths[0] };
}

/** A manifest whose runtime layout is exactly the spec, and its asset files in a temp dir. */
function fixture({ glb = makeGlb(), mutate = () => {}, knownDrift, knownDriftBase, specMutate } = {}) {
  const dir = tempDir();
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
  const opts = { specPath: SPEC_PATH, schemaPath: SCHEMA_PATH, manifestPath, knownDriftPath, stampPath: null };
  if (knownDriftBase) {
    opts.knownDriftBasePath = join(dir, "known-drift.base.json");
    writeFileSync(opts.knownDriftBasePath, JSON.stringify(knownDriftBase));
  }
  if (specMutate) {
    const s = clone(spec);
    specMutate(s);
    const specs = specDir([s]);
    Object.assign(opts, { specPath: specs.specPath, specDir: specs.dir });
  }
  return { dir, manifestPath, opts };
}

const drift = (entries) => ({ contract: "known-drift", version: 1, entries });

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

test("the validator refuses keywords beside $ref instead of ignoring them", () => {
  const s = { $defs: { n: { type: "number" } }, type: "object", properties: { a: { $ref: "#/$defs/n", maximum: 1 } } };
  assert.throws(() => validateSchema(s, { a: 5 }), /keywords beside \$ref: maximum/);
  const annotated = { $defs: { n: { type: "number" } }, properties: { a: { $ref: "#/$defs/n", description: "ok" } } };
  assert.deepEqual(validateSchema(annotated, { a: 5 }), []);
});

test("const, enum and uniqueItems compare objects regardless of key order", () => {
  assert.deepEqual(validateSchema({ const: { a: 1, b: 2 } }, { b: 2, a: 1 }), []);
  assert.deepEqual(validateSchema({ enum: [{ a: 1, b: [1, { c: 2, d: 3 }] }] }, { b: [1, { d: 3, c: 2 }], a: 1 }), []);
  assert.equal(validateSchema({ type: "array", uniqueItems: true }, [{ a: 1, b: 2 }, { b: 2, a: 1 }]).length, 1);
  assert.deepEqual(validateSchema({ type: "array", uniqueItems: true }, [[1, 2], [2, 1]]), []);
});

test("a binary rounding tie is accepted however the exporter rounds it", () => {
  // -37.8125 is exact in binary: JS toFixed gives -37.813, Python round() gives -37.812.
  for (const runtime of [-37.812, -37.813]) {
    const s = clone(spec);
    s.plots[0].door_blender[0] = -37.8125;
    s.plots[0].door_runtime[0] = runtime;
    assert.deepEqual(specConsistency(s), [], String(runtime));
  }
  const off = clone(spec);
  off.plots[0].door_blender[0] = -37.8125;
  off.plots[0].door_runtime[0] = -37.814;
  assert.match(specConsistency(off).join("\n"), /plots\[0\]\.door_runtime/);
});

test("each alias scope has exactly one alias, and the asset alias is the district GLB asset id", () => {
  const twoPresence = clone(spec);
  twoPresence.aliases.push({ id: "second-plaza", scope: "presence" });
  assert.match(specConsistency(twoPresence).join("\n"), /exactly one presence alias/);
  const noAsset = clone(spec);
  noAsset.aliases = noAsset.aliases.filter((a) => a.scope !== "asset");
  assert.match(specConsistency(noAsset).join("\n"), /exactly one asset alias/);
  const wrongAsset = clone(spec);
  wrongAsset.budgets.glb.asset_id = "another_asset";
  assert.match(specConsistency(wrongAsset).join("\n"), /asset alias .* budgets\.glb\.asset_id/);
});

test("the coordinate frame descriptions are pinned by the schema", () => {
  for (const key of ["blender", "runtime", "plan_direction", "yaw"]) {
    const s = clone(spec);
    s.coordinates[key] = "something else";
    assert.match(validateSchema(schema, s).join("\n"), new RegExp(`\\$\\.coordinates\\.${key}: expected`), key);
  }
});

test("district, alias and plot ids are unique across every spec", () => {
  const a = { ...clone(spec), file: "a.json" };
  const b = { ...clone(spec), file: "b.json" };
  const errors = crossSpecConsistency([{ file: "a.json", spec: a }, { file: "b.json", spec: b }]).join("\n");
  assert.match(errors, /b\.json: district id nervix_city_district_01 is already used by a\.json/);
  assert.match(errors, /b\.json: alias id central-plaza is already used by a\.json/);
  assert.match(errors, /b\.json: plot id slot-12 is already used by a\.json/);
  const c = clone(spec);
  c.id = "central-plaza";
  c.aliases = [];
  c.plots = [];
  assert.match(crossSpecConsistency([{ file: "a.json", spec }, { file: "c.json", spec: c }]).join("\n"), /c\.json: district id central-plaza is already used by a\.json/);
  assert.deepEqual(crossSpecConsistency([{ file: "a.json", spec }]), []);
});

// ---- GLB parsing ----------------------------------------------------------------------

test("glbStats counts every scene node that renders a mesh, not each mesh definition once", () => {
  const nodes = [{ mesh: 0 }, { mesh: 0 }, { children: [3] }, { mesh: 0 }, { mesh: 0 }];
  const glb = makeGlb({ meshes: 1, prims: 2, tris: 100, nodes, extra: { scene: 0, scenes: [{ nodes: [0, 1, 2] }] } });
  const stats = glbStats(parseGlb(glb), glb.length);
  // nodes 0, 1 and child 3 render mesh 0 (two primitives of 100 triangles); node 4 is outside the scene.
  assert.deepEqual(stats, { bytes: glb.length, meshes: 1, materials: 2, primitives: 6, triangles: 600 });
});

test("glbStats multiplies a node's mesh by its EXT_mesh_gpu_instancing instance count", () => {
  const instanced = { mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 2 } } } };
  const glb = makeGlb({ meshes: 1, prims: 1, tris: 10, nodes: [instanced], extra: { scenes: [{ nodes: [0] }] } });
  const json = parseGlb(glb);
  json.accessors.push({ count: 5, type: "VEC3", componentType: 5126 });
  assert.deepEqual(glbStats(json, glb.length), { bytes: glb.length, meshes: 1, materials: 2, primitives: 5, triangles: 50 });
});

test("glbStats without scenes counts every mesh node, and without nodes counts each mesh once", () => {
  const noScenes = parseGlb(makeGlb({ meshes: 1, tris: 10, nodes: [{ mesh: 0 }, { mesh: 0 }] }));
  assert.equal(glbStats(noScenes, 0).triangles, 20);
  const noNodes = parseGlb(makeGlb({ meshes: 3, tris: 10 }));
  assert.equal(glbStats(noNodes, 0).triangles, 30);
});

test("glbStats visits a node reached twice, or through a cycle, at most once per path", () => {
  const json = parseGlb(makeGlb({ meshes: 1, tris: 10, nodes: [{ mesh: 0, children: [1] }, { children: [0] }], extra: { scenes: [{ nodes: [0] }] } }));
  assert.equal(glbStats(json, 0).triangles, 10);
});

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

test("the manifest district must be the canonical id: an unknown id and every scoped alias fail", () => {
  for (const district of ["elsewhere", ...spec.aliases.map((a) => a.id)]) {
    assert.deepEqual(checks(checkWorld(fixture({ mutate: (m) => { m.district = district; } }).opts)), ["manifest.district"], district);
  }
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

test("a known drift is tied to its subject file and its expected value", () => {
  const other = makeGlb({ meshes: 1 }).length;
  const mutate = (m) => { m.assets[0].bytes = other + 4; };
  const entry = { check: "asset.bytes", subject: "other.glb", observed: other, expected: other + 4, finding: "X1" };
  assert.deepEqual(checkWorld(fixture({ mutate, knownDrift: drift([entry]) }).opts).errors, []);
  for (const wrong of [{ subject: spec.budgets.glb.file }, { subject: undefined }, { expected: other + 8 }]) {
    const report = checkWorld(fixture({ mutate, knownDrift: drift([{ ...entry, ...wrong }]) }).opts);
    assert.deepEqual(checks(report).sort(), ["asset.bytes", "known-drift.fixed"], JSON.stringify(wrong));
  }
  const missingExpected = { ...entry };
  delete missingExpected.expected;
  assert.deepEqual(checks(checkWorld(fixture({ mutate, knownDrift: drift([missingExpected]) }).opts)), ["known-drift.schema", "asset.bytes"]);
});

test("the known-drift list cannot grow: an entry missing from the base list fails", () => {
  const entry = { check: "manifest.district", observed: "elsewhere", expected: spec.id, finding: "M6" };
  const mutate = (m) => { m.district = "elsewhere"; };
  const grown = checkWorld(fixture({ mutate, knownDrift: drift([entry]), knownDriftBase: drift([]) }).opts);
  assert.deepEqual(checks(grown), ["known-drift.added"]);
  assert.match(grown.errors[0].message, /M6/);
  const changed = checkWorld(fixture({ mutate, knownDrift: drift([entry]), knownDriftBase: drift([{ ...entry, observed: "before" }]) }).opts);
  assert.deepEqual(checks(changed), ["known-drift.added"]);
  const kept = checkWorld(fixture({ mutate, knownDrift: drift([entry]), knownDriftBase: drift([entry]) }).opts);
  assert.deepEqual(kept.errors, []);
  assert.equal(kept.warnings.length, 1);
  const missingBase = fixture({ mutate, knownDrift: drift([entry]) });
  assert.deepEqual(checks(checkWorld({ ...missingBase.opts, knownDriftBasePath: join(missingBase.dir, "absent.json") })), ["known-drift.added"]);
});

test("a spec without the test builder door or the OpenPoker venue is reported, not a crash", () => {
  const report = checkWorld(fixture({ specMutate: (s) => { s.doors = []; s.venues = []; } }).opts);
  assert.deepEqual(checks(report).sort(), ["spec.doors", "spec.venues"]);
  assert.match(report.errors.find((e) => e.check === "spec.doors").message, /test_builder_door/);
  assert.match(report.errors.find((e) => e.check === "spec.venues").message, /openpoker/);
});

test("an asset path outside the manifest dir, a directory and an oversize file fail without being read", () => {
  const { opts } = fixture({
    mutate: (m, dir) => {
      mkdirSync(join(dir, "folder.glb"));
      writeFileSync(join(dir, "huge.bin"), "");
      truncateSync(join(dir, "huge.bin"), MAX_ASSET_BYTES + 1);
      m.assets.push({ id: "up", file: "../secret.txt", bytes: 42 }, { id: "folder", file: "folder.glb", bytes: 1 }, { id: "huge", file: "huge.bin", bytes: MAX_ASSET_BYTES + 1 });
    },
  });
  const report = checkWorld(opts);
  assert.deepEqual(checks(report).sort(), ["asset.file", "asset.path", "asset.size"]);
});

test("GLB marker nodes in the district frame must sit at their spec runtime point", () => {
  const op = spec.venues.find((v) => v.id === "openpoker");
  const marker = (t) => makeGlb({ meshes: 1, nodes: [{ name: op.marker, translation: t }, { name: "unrelated", translation: [9, 9, 9] }] });
  const withMarker = (t, frame = "district") => fixture({
    mutate: (m, dir) => {
      const glb = marker(t);
      writeFileSync(join(dir, "facade.glb"), glb);
      m.assets.push({ id: "facade", file: "facade.glb", bytes: glb.length, frame, placement_runtime: [0, 0, 0] });
    },
  }).opts;
  const float32 = op.threshold_runtime.map((v) => Math.fround(v));
  assert.deepEqual(checkWorld(withMarker(float32)).errors, []);
  const moved = checkWorld(withMarker([0, 0.6, -9.2]));
  assert.deepEqual(checks(moved), ["glb.marker"]);
  assert.match(moved.errors[0].message, new RegExp(op.marker));
  assert.deepEqual(checkWorld(withMarker([0, 0.6, -9.2], "salon_local")).errors, [], "a local-frame GLB is not in district coordinates");
});

test("every spec in the districts dir is checked, and plot, alias and district ids are unique across specs", () => {
  const second = clone(spec);
  second.id = "nervix_city_district_02";
  second.aliases = second.aliases.map((a) => ({ ...a, id: `${a.id}-2` }));
  second.plot_district = "merchant-quarter-2";
  second.budgets.glb.asset_id = "nervix_arrival_square-2";
  const dup = specDir([spec, second]);
  const report = checkWorld({ ...fixture().opts, specPath: dup.specPath, specDir: dup.dir });
  assert.deepEqual([...new Set(checks(report))], ["spec"]);
  assert.match(report.errors[0].message, /nervix_city_district_02\.json.*plot id slot-12/);
  const broken = clone(second);
  broken.plots = broken.plots.map((p, i) => ({ ...p, id: `slot-9${i}` }));
  broken.frozen = false;
  const bad = specDir([spec, broken]);
  const badReport = checkWorld({ ...fixture().opts, specPath: bad.specPath, specDir: bad.dir });
  assert.match(badReport.errors.map((e) => e.message).join("\n"), /nervix_city_district_02\.json: \$\.frozen/);
});

test("the CLI prints every mismatch and exits 1; it exits 0 when clean", () => {
  const bad = fixture({ mutate: (m) => { m.district = "elsewhere"; m.runtime_layout.plaza.spawn.x = 0; } });
  const args = (f) => [CLI, "--spec", SPEC_PATH, "--manifest", f.manifestPath, "--known-drift", f.opts.knownDriftPath, "--stamp", "none"];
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

test("a missing or unreadable build stamp fails, and null skips the stamp check", () => {
  const dir = mkdtempSync(join(tmpdir(), "check-stamp-"));
  tempDirs.push(dir);
  assert.deepEqual(checkStamp(null, dir), []);
  assert.deepEqual(checkStamp(join(dir, "absent.json"), dir).map((f) => f.check), ["build-stamp.missing"]);
  writeFileSync(join(dir, "bad.json"), "{not json");
  assert.deepEqual(checkStamp(join(dir, "bad.json"), dir).map((f) => f.check), ["build-stamp.invalid"]);
});
