#!/usr/bin/env node
/**
 * A2 world check: the committed slice manifest and its GLBs against the district spec.
 *
 *   node scripts/check-world.mjs [--spec <path>] [--manifest <path>] [--known-drift <path>] [--schema <path>]
 *
 * Checks, in order: the spec passes its schema and consistency rules; the manifest district is
 * the canonical id or an alias; the runtime layout (plaza spawn, bounds, test builder door,
 * GLB, chunks, OpenPoker door, plots) is the spec within 1e-6; every asset file exists and
 * matches its recorded bytes, sha256 and triangles; the district GLB is under every budget.
 *
 * known-drift.json lists mismatches accepted for now (a ratchet): a listed mismatch that still
 * reproduces is a warning; a listed one that no longer reproduces is an error, so the list
 * can only shrink. Exits 1 on any error.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadSpec } from "../shared/contracts/districts/district-spec.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DEFAULTS = {
  specPath: join(ROOT, "shared/contracts/districts/nervix_city_district_01.json"),
  schemaPath: join(ROOT, "shared/contracts/districts/district.schema.json"),
  manifestPath: join(ROOT, "app/public/slice/manifest.json"),
  knownDriftPath: join(ROOT, "shared/contracts/districts/known-drift.json"),
};
const TOL = 1e-6;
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

/** Budget-relevant counts of a parsed GLB. primitives is the draw-call proxy. */
export function glbStats(json, bytes) {
  const prims = (json.meshes ?? []).flatMap((m) => m.primitives ?? []);
  return {
    bytes,
    meshes: (json.meshes ?? []).length,
    materials: (json.materials ?? []).length,
    primitives: prims.length,
    triangles: prims.reduce((sum, p) => sum + primitiveTriangles(json, p), 0),
  };
}

// ---- comparison helpers ---------------------------------------------------------------

const show = (v) => JSON.stringify(v);
const near = (a, b) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= TOL;
const nearAll = (got, want) => Array.isArray(got) && got.length === want.length && got.every((g, i) => near(g, want[i]));
const pick = (obj, keys) => keys.map((k) => obj?.[k]);
const sorted = (list) => [...(list ?? [])].sort();

function issue(check, observed, expected, message) {
  return { check, observed, expected, message: message ?? `${show(observed)} != spec ${show(expected)}` };
}

// ---- checks ---------------------------------------------------------------------------

function checkDistrict(spec, manifest) {
  const known = [spec.id, ...spec.aliases.map((a) => a.id)];
  const out = [];
  if (manifest.schema_version !== 1) out.push(issue("manifest.schema_version", manifest.schema_version, 1));
  if (!known.includes(manifest.district)) {
    out.push(issue("manifest.district", manifest.district, spec.id, `${show(manifest.district)} is not ${spec.id} or an alias (${known.slice(1).join(", ")})`));
  }
  return out;
}

function checkPlaza(spec, layout) {
  const plaza = layout?.plaza;
  if (!plaza) return [issue("manifest.plaza", null, "runtime_layout.plaza", "runtime_layout.plaza is missing")];
  const out = [];
  const door = spec.doors.find((d) => d.id === "test_builder_door");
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

function checkAsset(spec, asset, dir) {
  const path = join(dir, asset.file ?? "");
  if (!asset.file || !existsSync(path)) return { errors: [issue("asset.exists", asset.file ?? null, "a file", `${asset.id}: ${asset.file} does not exist next to the manifest`)] };
  const buf = readFileSync(path);
  const out = [];
  if (asset.bytes !== buf.length) out.push(issue("asset.bytes", buf.length, asset.bytes, `${asset.file}: ${buf.length} bytes on disk, manifest records ${asset.bytes}`));
  if (asset.sha256 !== undefined) {
    const sha = createHash("sha256").update(buf).digest("hex");
    if (sha !== asset.sha256) out.push(issue("asset.sha256", sha, asset.sha256, `${asset.file}: sha256 ${sha} != manifest ${asset.sha256}`));
  }
  if (!asset.file.endsWith(".glb")) return { errors: out };
  let stats;
  try {
    stats = glbStats(parseGlb(buf), buf.length);
  } catch (err) {
    return { errors: [...out, issue("glb.parse", asset.file, "a glTF 2 binary", `${asset.file}: ${err.message}`)] };
  }
  if (asset.triangles !== undefined && asset.triangles !== stats.triangles) {
    out.push(issue("asset.triangles", stats.triangles, asset.triangles, `${asset.file}: ${stats.triangles} triangles in the GLB, manifest records ${asset.triangles}`));
  }
  return { errors: out, stats };
}

function checkBudgets(spec, stats) {
  const g = spec.budgets.glb;
  const limits = { bytes: g.bytes_below, triangles: g.triangles_below, meshes: g.meshes_below, materials: g.materials_below, primitives: g.primitives_below };
  return Object.entries(limits)
    .filter(([key, limit]) => !(stats[key] < limit))
    .map(([key, limit]) => issue(`glb.${key}`, stats[key], limit, `${g.file}: ${key} ${stats[key]} is not below the budget ${limit}`));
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

function loadKnownDrift(path) {
  if (!path || !existsSync(path)) return { entries: [], errors: [] };
  const doc = JSON.parse(readFileSync(path, "utf8"));
  const valid = doc?.contract === "known-drift" && doc.version === 1 && Array.isArray(doc.entries)
    && doc.entries.every((e) => typeof e.check === "string" && "observed" in e && typeof e.finding === "string");
  if (!valid) return { entries: [], errors: [issue("known-drift.schema", path, "known-drift v1", `${path}: not a known-drift v1 file`)] };
  return { entries: doc.entries, errors: [] };
}

function applyKnownDrift(found, entries) {
  const matches = (e, f) => e.check === f.check && show(e.observed) === show(f.observed);
  const errors = found.filter((f) => !entries.some((e) => matches(e, f)));
  const warnings = found.flatMap((f) => entries.filter((e) => matches(e, f)).map((e) => ({ check: f.check, finding: e.finding, message: f.message })));
  const fixed = entries
    .filter((e) => !found.some((f) => matches(e, f)))
    .map((e) => issue("known-drift.fixed", null, e.observed, `${e.finding}: known drift ${e.check} = ${show(e.observed)} no longer reproduces; remove it from known-drift.json`));
  return { errors: [...errors, ...fixed], warnings };
}

// ---- entry points ---------------------------------------------------------------------

/** Runs every check; returns { errors, warnings }, each [{ check, message, ... }]. */
export function checkWorld(options = {}) {
  const opts = { ...DEFAULTS, ...Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)) };
  const { spec, errors: specErrors } = loadSpec(opts.specPath, opts.schemaPath);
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
  return { errors: [...drift.errors, ...applied.errors].map(({ check, message, observed, expected }) => ({ check, message, observed, expected })), warnings: applied.warnings };
}

function parseArgs(argv) {
  const flags = { "--spec": "specPath", "--schema": "schemaPath", "--manifest": "manifestPath", "--known-drift": "knownDriftPath" };
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = flags[argv[i]];
    if (!key || argv[i + 1] === undefined) throw new Error(`usage: check-world.mjs ${Object.keys(flags).map((f) => `[${f} <path>]`).join(" ")}`);
    opts[key] = resolve(argv[i + 1]);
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
