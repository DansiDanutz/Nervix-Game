#!/usr/bin/env node
/**
 * A2 world check: the committed slice manifest and its GLBs against the district spec.
 *
 *   node scripts/check-world.mjs [--spec <path>] [--spec-dir <dir>] [--manifest <path>]
 *     [--known-drift <path>] [--known-drift-base <path>] [--schema <path>] [--stamp <path>|none]
 *
 * Checks, in order: every district spec in the spec dir (and --spec) passes its schema and
 * consistency rules, and district, alias and plot ids are unique across them; the manifest
 * district is the canonical id of --spec (an alias is a scoped name, never a manifest
 * district); the runtime layout (plaza spawn, bounds, test builder door, GLB, chunks,
 * OpenPoker door, plots) is the spec within 1e-6; every asset file is a plain file next to the
 * manifest, under MAX_ASSET_BYTES, and matches its recorded bytes, sha256 and triangles; marker
 * nodes in a district-frame GLB sit at their spec runtime point; the district GLB is under
 * every budget.
 *
 * known-drift.json lists mismatches accepted for now (a ratchet). An entry matches a mismatch
 * on check, subject (the asset file, or null), observed and expected. A listed mismatch that
 * still reproduces is a warning; a listed one that no longer reproduces is an error. With
 * --known-drift-base (CI passes the merge base's list), an entry the base does not hold is an
 * error, so the list cannot grow. Exits 1 on any error.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { canonical, crossSpecConsistency, loadSpec, toRuntimePoint } from "../shared/contracts/districts/district-spec.mjs";
import { STAMP_PATH, verifyStamp } from "./build-stamp.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DISTRICTS = join(ROOT, "shared/contracts/districts");
const DEFAULTS = {
  specPath: join(DISTRICTS, "nervix_city_district_01.json"),
  specDir: DISTRICTS,
  schemaPath: join(ROOT, "shared/contracts/districts/district.schema.json"),
  manifestPath: join(ROOT, "app/public/slice/manifest.json"),
  knownDriftPath: join(ROOT, "shared/contracts/districts/known-drift.json"),
  stampPath: join(ROOT, STAMP_PATH),
  stampRoot: ROOT,
};
const TOL = 1e-6;
/** Files in the spec dir that are not district specs. */
const NOT_SPECS = new Set(["district.schema.json", "known-drift.json"]);
/** An asset file is a plain name next to the manifest: no separators, no leading dot. */
const SAFE_FILE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
/** Largest asset file check-world reads (the district GLB budget is 20 MiB). */
export const MAX_ASSET_BYTES = 64 * 1024 * 1024;
/** GLB marker tolerance: half a unit of the 3-decimal spec point plus float32 storage. */
const MARKER_TOL = 1e-3;
const IDENTITY_ROTATION = [0, 0, 0, 1];
const IDENTITY_SCALE = [1, 1, 1];
const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const MODE_TRIANGLES = 4;
const MODE_STRIP = 5;
const MODE_FAN = 6;

// ---- GLB ------------------------------------------------------------------------------

/** Parses a glTF 2 binary header and its JSON chunk; throws a readable error otherwise. */
export function parseGlb(buf) {
  if (buf.length < 20 || buf.readUInt32LE(0) !== GLB_MAGIC) throw new Error("not a GLB: bad magic");
  const version = buf.readUInt32LE(4);
  if (version !== 2) throw new Error(`unsupported GLB version ${version}`);
  const length = buf.readUInt32LE(8);
  if (length !== buf.length) throw new Error(`GLB header length ${length} != file length ${buf.length}`);
  const jsonLength = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== CHUNK_JSON || 20 + jsonLength > buf.length) throw new Error("GLB first chunk is not a JSON chunk within the file length");
  return JSON.parse(buf.subarray(20, 20 + jsonLength).toString("utf8"));
}

function primitiveTriangles(json, prim) {
  const accessor = json.accessors?.[prim.indices ?? prim.attributes?.POSITION];
  const count = accessor?.count ?? 0;
  const mode = prim.mode ?? MODE_TRIANGLES;
  if (mode === MODE_TRIANGLES) return Math.floor(count / 3);
  if (mode === MODE_STRIP || mode === MODE_FAN) return Math.max(0, count - 2);
  return 0;
}

/** Instances one node draws: 1, or the EXT_mesh_gpu_instancing attribute count. */
function nodeInstances(json, node) {
  const attrs = node.extensions?.EXT_mesh_gpu_instancing?.attributes;
  const accessor = attrs && json.accessors?.[Object.values(attrs)[0]];
  return accessor?.count ?? 1;
}

/** Mesh draws as [meshIndex, instances]: each node of the default scene that renders a mesh.
 * Without scenes every mesh node counts; without nodes each mesh counts once. A node already
 * on the current path (a cycle, invalid glTF) is skipped so the walk always ends. */
function meshDraws(json) {
  const nodes = json.nodes ?? [];
  if (!nodes.length) return (json.meshes ?? []).map((_, i) => [i, 1]);
  if (!json.scenes?.length) return nodes.filter((n) => n.mesh !== undefined).map((n) => [n.mesh, nodeInstances(json, n)]);
  const walk = (index, path) => {
    const node = nodes[index];
    if (!node || path.has(index)) return [];
    const inner = new Set([...path, index]);
    const own = node.mesh !== undefined ? [[node.mesh, nodeInstances(json, node)]] : [];
    return [...own, ...(node.children ?? []).flatMap((c) => walk(c, inner))];
  };
  const scene = json.scenes[json.scene ?? 0] ?? json.scenes[0];
  return (scene.nodes ?? []).flatMap((root) => walk(root, new Set()));
}

/** Budget-relevant counts of a parsed GLB. primitives (the draw-call proxy) and triangles are
 * rendered totals: a mesh drawn by several nodes, or instanced, counts once per draw, matching
 * the exporter's per-object triangle count. meshes and materials count definitions. */
export function glbStats(json, bytes) {
  const draws = meshDraws(json).flatMap(([mesh, n]) => (json.meshes?.[mesh]?.primitives ?? []).map((p) => [p, n]));
  return {
    bytes,
    meshes: (json.meshes ?? []).length,
    materials: (json.materials ?? []).length,
    primitives: draws.reduce((sum, [, n]) => sum + n, 0),
    triangles: draws.reduce((sum, [p, n]) => sum + n * primitiveTriangles(json, p), 0),
  };
}

// ---- comparison helpers ---------------------------------------------------------------

const show = (v) => JSON.stringify(v);
const near = (a, b) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= TOL;
const nearAll = (got, want) => Array.isArray(got) && got.length === want.length && got.every((g, i) => near(g, want[i]));
const pick = (obj, keys) => keys.map((k) => obj?.[k]);
const sorted = (list) => [...(list ?? [])].sort();

/** subject names the file an issue is about (an asset file), or null for manifest-wide checks. */
function issue(check, observed, expected, message, subject = null) {
  return { check, subject, observed, expected, message: message ?? `${show(observed)} != spec ${show(expected)}` };
}

// ---- checks ---------------------------------------------------------------------------

function checkDistrict(spec, manifest) {
  const out = [];
  if (manifest.schema_version !== 1) out.push(issue("manifest.schema_version", manifest.schema_version, 1));
  if (manifest.district !== spec.id) {
    const alias = spec.aliases.find((a) => a.id === manifest.district);
    const why = alias ? `the ${alias.scope} alias of ${spec.id}, not the canonical id` : `not ${spec.id}`;
    out.push(issue("manifest.district", manifest.district, spec.id, `${show(manifest.district)} is ${why}`));
  }
  return out;
}

function checkPlaza(spec, layout) {
  const plaza = layout?.plaza;
  if (!plaza) return [issue("manifest.plaza", null, "runtime_layout.plaza", "runtime_layout.plaza is missing")];
  const door = spec.doors.find((d) => d.id === "test_builder_door");
  if (!door) return [issue("spec.doors", null, "test_builder_door", "the spec has no test_builder_door door to check runtime_layout.plaza against")];
  const out = [];
  const xzYaw = ["x", "z", "yaw"];
  const r = spec.bounds.runtime;
  const want = {
    spawn: [spec.spawn.runtime[0], spec.spawn.runtime[2], spec.spawn.yaw],
    bounds: [r.minX, r.maxX, r.minZ, r.maxZ],
    door: pick(door.runtime, xzYaw),
  };
  const got = { spawn: pick(plaza.spawn, xzYaw), bounds: pick(plaza.bounds, ["minX", "maxX", "minZ", "maxZ"]), door: pick(plaza.test_builder_door, xzYaw) };
  if (!nearAll(got.spawn, want.spawn)) out.push(issue("manifest.plaza.spawn", got.spawn, want.spawn, `spawn [x, z, yaw] ${show(got.spawn)} != spec ${show(want.spawn)}`));
  if (!nearAll(got.bounds, want.bounds)) out.push(issue("manifest.plaza.bounds", got.bounds, want.bounds, `bounds [minX, maxX, minZ, maxZ] ${show(got.bounds)} != spec ${show(want.bounds)}`));
  if (!nearAll(got.door, want.door)) out.push(issue("manifest.plaza.test_builder_door", got.door, want.door, `test_builder_door [x, z, yaw] ${show(got.door)} != spec ${show(want.door)}`));
  if (plaza.glb !== spec.budgets.glb.file) out.push(issue("manifest.plaza.glb", plaza.glb, spec.budgets.glb.file));
  if (show(sorted(plaza.replaces_chunks)) !== show(sorted(spec.chunks.required))) {
    out.push(issue("manifest.plaza.replaces_chunks", sorted(plaza.replaces_chunks), sorted(spec.chunks.required)));
  }
  return out;
}

function checkFacadeDoor(spec, layout) {
  const op = spec.venues.find((v) => v.id === "openpoker");
  if (!op) return [issue("spec.venues", null, "openpoker", "the spec has no openpoker venue to check runtime_layout.facade_door against")];
  const want = [op.threshold_runtime[0], op.threshold_runtime[2], op.yaw];
  const got = pick(layout?.facade_door, ["x", "z", "yaw"]);
  return nearAll(got, want) ? [] : [issue("manifest.facade_door", got, want, `facade_door [x, z, yaw] ${show(got)} != spec openpoker ${show(want)}`)];
}

function checkPlots(spec, layout) {
  const plots = layout?.plots ?? [];
  const out = [];
  const ids = plots.map((p) => p.id);
  const wantIds = spec.plots.map((p) => p.id);
  if (show(ids) !== show(wantIds)) out.push(issue("manifest.plots.ids", ids, wantIds));
  for (const want of spec.plots) {
    const got = plots.find((p) => p.id === want.id);
    if (!got) continue;
    const g = { district: got.district, sizeClass: got.sizeClass, door: got.door, outward: got.outward, yaw: got.yaw };
    const w = { district: spec.plot_district, sizeClass: want.size_class, door: want.door_runtime, outward: want.outward_runtime, yaw: want.yaw };
    const ok = g.district === w.district && g.sizeClass === w.sizeClass && nearAll(g.door, w.door) && nearAll(g.outward, w.outward) && near(g.yaw, w.yaw);
    if (!ok) out.push(issue(`manifest.plots.${want.id}`, g, w));
  }
  return out;
}

/** Reads an asset file only when it is a plain file of a bounded size next to the manifest. */
function readAsset(asset, dir) {
  const file = asset.file;
  if (typeof file !== "string" || !SAFE_FILE.test(file)) {
    return { error: issue("asset.path", file ?? null, "a plain file name", `${asset.id}: ${show(file ?? null)} is not a plain file name next to the manifest`, file ?? null) };
  }
  const st = statSync(join(dir, file), { throwIfNoEntry: false });
  if (!st) return { error: issue("asset.exists", file, "a file", `${asset.id}: ${file} does not exist next to the manifest`, file) };
  if (!st.isFile()) return { error: issue("asset.file", file, "a regular file", `${asset.id}: ${file} is not a regular file`, file) };
  if (st.size > MAX_ASSET_BYTES) return { error: issue("asset.size", st.size, MAX_ASSET_BYTES, `${file}: ${st.size} bytes is over the ${MAX_ASSET_BYTES}-byte read cap`, file) };
  return { buf: readFileSync(join(dir, file)) };
}

/** Spec marker names and the runtime point each must sit at in a district-frame GLB. */
function specMarkers(spec) {
  return new Map([
    [spec.spawn.marker, spec.spawn.runtime],
    ...spec.doors.map((d) => [d.marker, toRuntimePoint(d.position_blender)]),
    ...spec.venues.map((v) => [v.marker, v.threshold_runtime]),
    ...spec.plots.map((p) => [p.marker, p.door_runtime]),
  ]);
}

const isIdentity = (node) => !node.matrix && same(node.rotation ?? IDENTITY_ROTATION, IDENTITY_ROTATION) && same(node.scale ?? IDENTITY_SCALE, IDENTITY_SCALE);
const same = (a, b) => canonical(a) === canonical(b);

/** World translation of a node through its ancestors, or null when an ancestor rotates or scales. */
function worldTranslation(nodes, parents, index) {
  const own = nodes[index].matrix ? null : (nodes[index].translation ?? [0, 0, 0]);
  if (!own) return null;
  const parent = parents.get(index);
  if (parent === undefined) return own;
  if (!isIdentity(nodes[parent])) return null;
  const base = worldTranslation(nodes, parents, parent);
  return base && own.map((v, i) => v + base[i]);
}

function checkMarkers(spec, asset, json) {
  const placement = asset.placement_runtime ?? [0, 0, 0];
  if (asset.frame !== "district" || placement.some((v) => v !== 0)) return [];
  const want = specMarkers(spec);
  const nodes = json.nodes ?? [];
  const parents = new Map(nodes.flatMap((n, i) => (n.children ?? []).map((c) => [c, i])));
  return nodes.flatMap((node, i) => {
    if (!want.has(node.name)) return [];
    const expected = want.get(node.name);
    const got = worldTranslation(nodes, parents, i);
    if (!got) return [issue("glb.marker", node.name, expected, `${asset.file}: marker ${node.name} has a matrix, rotated or scaled parent; its position cannot be checked`, asset.file)];
    const ok = got.every((v, k) => Math.abs(v - expected[k]) <= MARKER_TOL);
    return ok ? [] : [issue("glb.marker", got, expected, `${asset.file}: marker ${node.name} at ${show(got)} != spec runtime ${show(expected)}`, asset.file)];
  });
}

function checkAsset(spec, asset, dir) {
  const { buf, error } = readAsset(asset, dir);
  if (error) return { errors: [error] };
  const file = asset.file;
  const out = [];
  if (asset.bytes !== buf.length) out.push(issue("asset.bytes", buf.length, asset.bytes, `${file}: ${buf.length} bytes on disk, manifest records ${asset.bytes}`, file));
  if (asset.sha256 !== undefined) {
    const sha = createHash("sha256").update(buf).digest("hex");
    if (sha !== asset.sha256) out.push(issue("asset.sha256", sha, asset.sha256, `${file}: sha256 ${sha} != manifest ${asset.sha256}`, file));
  }
  if (!file.endsWith(".glb")) return { errors: out };
  let json;
  try {
    json = parseGlb(buf);
  } catch (err) {
    return { errors: [...out, issue("glb.parse", file, "a glTF 2 binary", `${file}: ${err.message}`, file)] };
  }
  const stats = glbStats(json, buf.length);
  if (asset.triangles !== undefined && asset.triangles !== stats.triangles) {
    out.push(issue("asset.triangles", stats.triangles, asset.triangles, `${file}: ${stats.triangles} triangles in the GLB, manifest records ${asset.triangles}`, file));
  }
  return { errors: [...out, ...checkMarkers(spec, asset, json)], stats };
}

function checkBudgets(spec, stats) {
  const g = spec.budgets.glb;
  const limits = { bytes: g.bytes_below, triangles: g.triangles_below, meshes: g.meshes_below, materials: g.materials_below, primitives: g.primitives_below };
  return Object.entries(limits)
    .filter(([key, limit]) => !(stats[key] < limit))
    .map(([key, limit]) => issue(`glb.${key}`, stats[key], limit, `${g.file}: ${key} ${stats[key]} is not below the budget ${limit}`, g.file));
}

function checkAssets(spec, manifest, dir) {
  const out = [];
  let districtStats;
  for (const asset of manifest.assets ?? []) {
    const { errors, stats } = checkAsset(spec, asset, dir);
    out.push(...errors);
    if (asset.file === spec.budgets.glb.file) districtStats = stats;
  }
  const glbAsset = (manifest.assets ?? []).find((a) => a.file === spec.budgets.glb.file);
  if (!glbAsset || glbAsset.id !== spec.budgets.glb.asset_id) out.push(issue("manifest.glb_asset", glbAsset?.id ?? null, spec.budgets.glb.asset_id));
  if (districtStats) out.push(...checkBudgets(spec, districtStats));
  return out;
}

// ---- known drift ----------------------------------------------------------------------

const validEntry = (e) => typeof e?.check === "string" && "observed" in e && "expected" in e && typeof e.finding === "string"
  && (e.subject === undefined || e.subject === null || typeof e.subject === "string");

/** A missing file is an empty list (a merge base without the file has no accepted drift). */
function loadKnownDrift(path) {
  if (!path || !existsSync(path)) return { entries: [], errors: [] };
  const doc = JSON.parse(readFileSync(path, "utf8"));
  const valid = doc?.contract === "known-drift" && doc.version === 1 && Array.isArray(doc.entries) && doc.entries.every(validEntry);
  if (!valid) return { entries: [], errors: [issue("known-drift.schema", path, "known-drift v1", `${path}: not a known-drift v1 file (each entry needs check, observed, expected, finding; subject is optional)`)] };
  return { entries: doc.entries, errors: [] };
}

/** The identity of a drift: check, subject, observed and expected, independent of key order. */
const driftKey = (d) => canonical([d.check, d.subject ?? null, d.observed, d.expected]);
const describe = (e) => `${e.check}${e.subject ? ` (${e.subject})` : ""} = ${show(e.observed)}, expected ${show(e.expected)}`;

function applyKnownDrift(found, entries) {
  const keys = new Set(entries.map(driftKey));
  const errors = found.filter((f) => !keys.has(driftKey(f)));
  const warnings = found.flatMap((f) => entries.filter((e) => driftKey(e) === driftKey(f)).map((e) => ({ check: f.check, finding: e.finding, message: f.message })));
  const foundKeys = new Set(found.map(driftKey));
  const fixed = entries
    .filter((e) => !foundKeys.has(driftKey(e)))
    .map((e) => issue("known-drift.fixed", null, e.observed, `${e.finding}: known drift ${describe(e)} no longer reproduces; remove it from known-drift.json`, e.subject ?? null));
  return { errors: [...errors, ...fixed], warnings };
}

/** Entries the merge base does not hold: the list may only shrink. */
function knownDriftGrowth(entries, baseEntries) {
  const base = new Set(baseEntries.map(driftKey));
  return entries
    .filter((e) => !base.has(driftKey(e)))
    .map((e) => issue("known-drift.added", e.observed, null, `${e.finding}: known drift ${describe(e)} is not in the base known-drift list; fix the mismatch instead of listing it`, e.subject ?? null));
}

// ---- specs ----------------------------------------------------------------------------

/** Every district spec: --spec plus each *.json in the spec dir, once per resolved path. */
function specPaths(specPath, specDir) {
  const inDir = existsSync(specDir)
    ? readdirSync(specDir).filter((f) => f.endsWith(".json") && !NOT_SPECS.has(f)).sort().map((f) => join(specDir, f))
    : [];
  return [...new Set([specPath, ...inDir].map((p) => resolve(p)))];
}

function loadSpecs(opts) {
  const loaded = specPaths(opts.specPath, opts.specDir).map((path) => ({ file: basename(path), ...loadSpec(path, opts.schemaPath) }));
  const own = loaded.flatMap(({ file, errors }) => errors.map((m) => `${file}: ${m}`));
  const errors = own.length ? own : crossSpecConsistency(loaded);
  return { spec: loaded[0].spec, errors };
}

/**
 * Build-stamp findings for the committed binaries (scripts/build-stamp.mjs). A missing stamp is an
 * error: every committed slice binary must come from scripts/build-district.mjs. Known drift never
 * waives these. stampPath null skips the check (fixture trees that have no build).
 */
export function checkStamp(stampPath, root) {
  if (stampPath === null) return [];
  if (!existsSync(stampPath)) return [issue("build-stamp.missing", null, null, "no build stamp: run scripts/build-district.mjs", STAMP_PATH)];
  let stamp;
  try {
    stamp = JSON.parse(readFileSync(stampPath, "utf8"));
  } catch {
    stamp = null;
  }
  return verifyStamp(root, stamp);
}

// ---- entry points ---------------------------------------------------------------------

/** Runs every check; returns { errors, warnings }, each [{ check, message, ... }]. */
export function checkWorld(options = {}) {
  const opts = { ...DEFAULTS, ...Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)) };
  const { spec, errors: specErrors } = loadSpecs(opts);
  if (specErrors.length) return { errors: specErrors.map((m) => issue("spec", null, null, m)), warnings: [] };
  const manifest = JSON.parse(readFileSync(opts.manifestPath, "utf8"));
  const layout = manifest.runtime_layout;
  const found = [
    ...checkDistrict(spec, manifest),
    ...checkPlaza(spec, layout),
    ...checkFacadeDoor(spec, layout),
    ...checkPlots(spec, layout),
    ...checkAssets(spec, manifest, dirname(opts.manifestPath)),
  ];
  const drift = loadKnownDrift(opts.knownDriftPath);
  const applied = applyKnownDrift(found, drift.entries);
  const base = opts.knownDriftBasePath ? loadKnownDrift(opts.knownDriftBasePath) : { entries: drift.entries, errors: [] };
  const grown = knownDriftGrowth(drift.entries, base.entries);
  const errors = [...checkStamp(opts.stampPath, opts.stampRoot), ...drift.errors, ...base.errors, ...grown, ...applied.errors];
  return { errors: errors.map(({ check, subject, message, observed, expected }) => ({ check, subject, message, observed, expected })), warnings: applied.warnings };
}

function parseArgs(argv) {
  const flags = {
    "--spec": "specPath", "--spec-dir": "specDir", "--schema": "schemaPath", "--manifest": "manifestPath",
    "--known-drift": "knownDriftPath", "--known-drift-base": "knownDriftBasePath", "--stamp": "stampPath",
  };
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = flags[argv[i]];
    if (!key || argv[i + 1] === undefined) throw new Error(`usage: check-world.mjs ${Object.keys(flags).map((f) => `[${f} <path>]`).join(" ")}`);
    opts[key] = key === "stampPath" && argv[i + 1] === "none" ? null : resolve(argv[i + 1]);
  }
  return opts;
}

function main() {
  let report;
  try {
    report = checkWorld(parseArgs(process.argv.slice(2)));
  } catch (err) {
    process.stderr.write(`check-world: ${err.message}\n`);
    process.exit(2);
  }
  for (const w of report.warnings) process.stdout.write(`check-world: known drift (${w.finding}) ${w.check}: ${w.message}\n`);
  if (report.errors.length) {
    for (const e of report.errors) process.stderr.write(`check-world: FAIL ${e.check}: ${e.message}\n`);
    process.stderr.write(`check-world: ${report.errors.length} mismatch(es)\n`);
    process.exit(1);
  }
  process.stdout.write(`check-world: OK (${report.warnings.length} known drift warning(s))\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
