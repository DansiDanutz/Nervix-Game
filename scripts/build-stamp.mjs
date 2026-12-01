/**
 * The district build stamp: which source files a slice build read, and what it wrote.
 *
 * scripts/build-district.mjs writes app/public/slice/build-stamp.json after a real Blender build.
 * check-world reads it in CI, where there is no Blender: an input whose sha256 differs from the
 * stamp means the committed binaries are stale (rebuild); an output whose sha256 differs means a
 * binary was edited outside the build. No timestamps, so two identical builds write the same stamp.
 *
 * Inputs are the district spec, the plot contract, the district .blend, the Python modules the
 * build entry scripts import (followed transitively inside blender/scripts), and the texture,
 * asset and kit files those modules load. The slice .blend is an intermediate and is not stamped.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export const STAMP_CONTRACT = "district-build-stamp";
export const STAMP_VERSION = 1;
export const STAMP_PATH = "app/public/slice/build-stamp.json";
/** The Blender the committed binaries are built with; other versions export different bytes. */
export const REQUIRED_BLENDER = "5.3.0";

/** The pipeline, in order: [script, extra args]. Each runs as `blender -b [file] --python <script> -- <args>`. */
export const BUILD_STEPS = [
  { script: "build_openpoker_slice.py", args: [] },
  { script: "build_arrival_slice.py", args: [] },
  { script: "arrival_bake.py", args: ["--reuse"] },
  { script: "export_openpoker_slice.py", args: [], openSlice: true },
  { script: "export_arrival_slice.py", args: [], openSlice: true },
];

const SCRIPT_DIR = "blender/scripts";
const FIXED_INPUTS = [
  "shared/contracts/house-plots.json",
  "blender/scenes/nervix_city_district_01.blend",
  "app/public/kits/k1/k1_pedestrian.glb",
];
const INPUT_DIRS = ["blender/textures/arrival", "blender/textures/openpoker", "blender/assets/fountain"];
export const OUTPUTS = [
  "app/public/slice/manifest.json",
  "app/public/slice/nervix_arrival_square.glb",
  "app/public/slice/nervix_openpoker_facade.glb",
  "app/public/slice/nervix_openpoker_salon.glb",
];
const IMPORT_LINE = /^\s*(?:from\s+([A-Za-z_]\w*)|import\s+([A-Za-z_]\w*))/gm;

const toPosix = (p) => p.split(sep).join("/");
export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** Every local module the entry scripts import, transitively; sorted repo-relative paths. */
export function scriptClosure(root, entries = BUILD_STEPS.map((s) => s.script)) {
  const seen = new Set();
  const queue = [...entries];
  while (queue.length) {
    const name = queue.shift();
    if (seen.has(name)) continue;
    const path = join(root, SCRIPT_DIR, name);
    if (!existsSync(path)) throw new Error(`build script missing: ${SCRIPT_DIR}/${name}`);
    seen.add(name);
    for (const m of readFileSync(path, "utf8").matchAll(IMPORT_LINE)) {
      const mod = `${m[1] ?? m[2]}.py`;
      if (!seen.has(mod) && existsSync(join(root, SCRIPT_DIR, mod))) queue.push(mod);
    }
  }
  return [...seen].map((n) => `${SCRIPT_DIR}/${n}`).sort();
}

function filesUnder(root, dir) {
  const abs = join(root, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs, { recursive: true })
    .map((f) => join(abs, f))
    .filter((p) => statSync(p).isFile() && !p.split(sep).some((part) => part.startsWith(".")))
    .map((p) => toPosix(relative(root, p)));
}

/** Sorted repo-relative paths of every file the build of `district` reads. */
export function stampInputs(root, district) {
  const spec = `shared/contracts/districts/${district}.json`;
  const paths = [spec, ...FIXED_INPUTS, ...scriptClosure(root), ...INPUT_DIRS.flatMap((d) => filesUnder(root, d))];
  for (const p of paths) if (!existsSync(join(root, p))) throw new Error(`build input missing: ${p}`);
  return [...new Set(paths)].sort();
}

const hashPath = (root, path) => sha256(readFileSync(join(root, path)));

/** The inputs of `district` as they are on disk now, and their combined input_sha256. */
export function hashInputs(root, district) {
  const inputs = stampInputs(root, district).map((path) => ({ path, sha256: hashPath(root, path) }));
  return { inputs, input_sha256: sha256(inputs.map((i) => `${i.sha256}  ${i.path}\n`).join("")) };
}

/**
 * The stamp for the current tree. Pure apart from reading files. Inputs are hashed as they are
 * after the build, so the stamp matches the tree that gets committed (the build regenerates the
 * procedural textures in blender/textures, which are also inputs of later steps).
 */
export function computeStamp(root, { district, blenderVersion }) {
  if (!district || !blenderVersion) throw new Error("computeStamp needs district and blenderVersion");
  const { inputs, input_sha256 } = hashInputs(root, district);
  const outputs = OUTPUTS.map((path) => {
    if (!existsSync(join(root, path))) throw new Error(`build output missing: ${path}`);
    const buf = readFileSync(join(root, path));
    return { path, sha256: sha256(buf), bytes: buf.length };
  });
  return {
    contract: STAMP_CONTRACT,
    version: STAMP_VERSION,
    district,
    blender_version: blenderVersion,
    input_sha256,
    inputs,
    outputs,
  };
}

export const serializeStamp = (stamp) => `${JSON.stringify(stamp, null, 2)}\n`;

const finding = (check, subject, message) => ({ check, subject, message, observed: null, expected: null });

/**
 * Findings for a committed stamp against the tree: build-stamp.invalid (unreadable, wrong
 * contract or output list, or built with another Blender than REQUIRED_BLENDER), build-stamp.stale (an input was added, removed or changed since the build) and
 * build-stamp.output (an output differs from what the build wrote).
 */
export function verifyStamp(root, stamp) {
  if (stamp?.contract !== STAMP_CONTRACT || stamp?.version !== STAMP_VERSION || !Array.isArray(stamp.inputs) || !Array.isArray(stamp.outputs)) {
    return [finding("build-stamp.invalid", STAMP_PATH, `not a ${STAMP_CONTRACT} v${STAMP_VERSION} file`)];
  }
  const stamped = stamp.outputs.map((o) => o.path).sort();
  if (JSON.stringify(stamped) !== JSON.stringify([...OUTPUTS].sort())) {
    return [finding("build-stamp.invalid", STAMP_PATH, `outputs must be exactly ${OUTPUTS.join(", ")}`)];
  }
  if (stamp.blender_version !== REQUIRED_BLENDER) {
    return [finding("build-stamp.invalid", STAMP_PATH, `built with Blender ${stamp.blender_version}, not ${REQUIRED_BLENDER}: rebuild`)];
  }
  let current;
  try {
    current = stampInputs(root, stamp.district);
  } catch (err) {
    return [finding("build-stamp.stale", null, err.message)];
  }
  const recorded = new Map(stamp.inputs.map((i) => [i.path, i.sha256]));
  const stale = [
    ...current.filter((p) => !recorded.has(p)).map((p) => finding("build-stamp.stale", p, "input added since the build: rebuild")),
    ...[...recorded.keys()].filter((p) => !current.includes(p)).map((p) => finding("build-stamp.stale", p, "input removed since the build: rebuild")),
    ...current.filter((p) => recorded.has(p) && recorded.get(p) !== hashPath(root, p)).map((p) => finding("build-stamp.stale", p, "input changed since the build: rebuild")),
  ];
  const outputs = stamp.outputs.flatMap(({ path, sha256: expected }) => {
    if (!existsSync(join(root, path))) return [finding("build-stamp.output", path, "build output missing")];
    return hashPath(root, path) === expected ? [] : [finding("build-stamp.output", path, "differs from the build: edited outside scripts/build-district.mjs")];
  });
  return [...stale, ...outputs];
}
