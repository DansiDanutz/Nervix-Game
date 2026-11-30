#!/usr/bin/env node
/**
 * One command from the district source to the committed runtime slice.
 *
 *   node scripts/build-district.mjs <district-id> [--check] [--rebake]
 *
 * 1. Copies the district .blend over the slice .blend, so every build starts from the same file
 *    (the build scripts otherwise build on top of whatever slice .blend is on disk).
 * 2. Runs BUILD_STEPS from scripts/build-stamp.mjs in Blender, stopping at the first failure.
 *    The lightmap step reuses the committed atlas; --rebake runs the full Cycles bake instead
 *    in 8 parts (slow: about an hour; see docs/district-build.md).
 * 3. Writes app/public/slice/build-stamp.json.
 *
 * --check is the determinism check: it needs the stamped files clean in git, rebuilds, compares the
 * whole fresh stamp with the committed one, then restores the stamped files from git, so the tree
 * ends as it started. Exit 0 reproducible, 1 not (or inputs changed since the stamp), 2 toolchain.
 * --check cannot be combined with --rebake (a fresh Cycles bake is not bit-reproducible).
 *
 * Blender is $BLENDER or `blender` on PATH and must be REQUIRED_BLENDER. Temp files go to $TMPDIR.
 * Every step runs with --python-exit-code 1: Blender otherwise exits 0 when a script raises.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { BUILD_STEPS, REQUIRED_BLENDER, STAMP_PATH, computeStamp, serializeStamp } from "./build-stamp.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DISTRICT_BLEND = "blender/scenes/nervix_city_district_01.blend";
const SLICE_BLEND = "blender/scenes/nervix_city_slice_01.blend";
/** Districts this pipeline builds. A new district adds its entry here with its own blend pair. */
const BUILDABLE = new Set(["nervix_city_district_01"]);
const BAKE_ARGS = ["--size", "2048", "--samples", "48"];
const BAKE_PARTS = 8;
/** Everything a build writes that git tracks; --check restores these afterwards. */
const STAMPED_DIRS = ["app/public/slice", "blender/textures", "blender/assets"];
const USAGE = "usage: build-district.mjs <district-id> [--check | --rebake]";

export function parseArgs(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const ids = argv.filter((a) => !a.startsWith("--"));
  const unknown = [...flags].filter((f) => f !== "--check" && f !== "--rebake");
  if (ids.length !== 1 || unknown.length) throw new Error(USAGE);
  if (flags.has("--check") && flags.has("--rebake")) throw new Error(`--check and --rebake cannot be combined; ${USAGE}`);
  if (!BUILDABLE.has(ids[0])) throw new Error(`no build pipeline for district "${ids[0]}" (known: ${[...BUILDABLE].join(", ")})`);
  return { district: ids[0], check: flags.has("--check"), rebake: flags.has("--rebake") };
}

/**
 * The Blender command lines, in order, for a build. --rebake replaces the atlas-reuse step with
 * BAKE_PARTS Cycles processes: a long bake is stopped at ~15 min on this machine, so each part
 * bakes every BAKE_PARTS-th object into the shared float atlas and only the last part encodes it.
 */
export function plan({ rebake }) {
  const command = (script, args, openSlice) => [
    "--background", "--factory-startup", "--python-exit-code", "1",
    ...(openSlice ? [SLICE_BLEND] : []),
    "--python", `blender/scripts/${script}`,
    ...(args.length ? ["--", ...args] : []),
  ];
  return BUILD_STEPS.flatMap(({ script, args, openSlice }) => {
    if (script !== "arrival_bake.py" || !rebake) return [command(script, args, openSlice)];
    return Array.from({ length: BAKE_PARTS }, (_, part) =>
      command(script, [...BAKE_ARGS, "--part", String(part), "--parts", String(BAKE_PARTS)], openSlice));
  });
}

const blender = () => process.env.BLENDER || "blender";

function blenderVersion() {
  const out = spawnSync(blender(), ["--version"], { encoding: "utf8" });
  if (out.status !== 0) throw new Error(`cannot run ${blender()} --version: ${out.stderr || out.error}`);
  const m = out.stdout.match(/^Blender (\S+)/m);
  if (!m) throw new Error("unrecognized blender --version output");
  return m[1];
}

function run(argv) {
  process.stderr.write(`build-district: ${blender()} ${argv.join(" ")}\n`);
  const res = spawnSync(blender(), argv, { cwd: ROOT, stdio: "inherit" });
  if (res.status !== 0) throw new Error(`step failed (exit ${res.status ?? res.signal}): ${argv.join(" ")}`);
}

/**
 * Compare a fresh stamp with the committed one. Pure, so it is unit-tested.
 * Returns { code, lines }: 0 reproducible, 1 not reproducible or inputs changed, 2 other Blender.
 */
export function compareStamps(committed, fresh) {
  if (!committed) return { code: 1, lines: [`no committed ${STAMP_PATH}: build without --check first`] };
  if (committed.blender_version !== fresh.blender_version) {
    return { code: 2, lines: [`${STAMP_PATH} was built with Blender ${committed.blender_version}, this is ${fresh.blender_version}`] };
  }
  if (committed.input_sha256 !== fresh.input_sha256) {
    const recorded = new Map((committed.inputs ?? []).map((i) => [i.path, i.sha256]));
    const changed = fresh.inputs.filter((i) => recorded.get(i.path) !== i.sha256).map((i) => i.path);
    const removed = [...recorded.keys()].filter((p) => !fresh.inputs.some((i) => i.path === p));
    return { code: 1, lines: [...changed.map((p) => `input ${p} changed since the stamp`), ...removed.map((p) => `input ${p} removed since the stamp`),
      "inputs changed since the committed stamp: build without --check and commit first"] };
  }
  const differs = fresh.outputs.filter((o) => !(committed.outputs ?? []).some((c) => c.path === o.path && c.sha256 === o.sha256));
  const lines = differs.map((o) => `${o.path} differs from ${STAMP_PATH}`);
  return differs.length ? { code: 1, lines: [...lines, "NOT reproducible"] } : { code: 0, lines: ["reproducible"] };
}

function git(args) {
  const res = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  if (res.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr || res.error}`);
  return res.stdout;
}

function build(opts) {
  const version = blenderVersion();
  if (version !== REQUIRED_BLENDER) throw new Error(`Blender ${version} found, the build needs ${REQUIRED_BLENDER} (set $BLENDER)`);
  copyFileSync(join(ROOT, DISTRICT_BLEND), join(ROOT, SLICE_BLEND));
  for (const argv of plan(opts)) run(argv);
  return computeStamp(ROOT, { district: opts.district, blenderVersion: version });
}

function check(opts) {
  const dirty = git(["status", "--porcelain", "--", ...STAMPED_DIRS]);
  if (dirty.trim()) throw new Error(`--check needs ${STAMPED_DIRS.join(", ")} clean in git (it restores them afterwards):\n${dirty}`);
  const stampFile = join(ROOT, STAMP_PATH);
  const committed = existsSync(stampFile) ? JSON.parse(readFileSync(stampFile, "utf8")) : null;
  try {
    const { code, lines } = compareStamps(committed, build(opts));
    for (const line of lines) process.stdout.write(`build-district: ${line}\n`);
    return code;
  } finally {
    git(["checkout", "--", ...STAMPED_DIRS]);
    git(["clean", "-fdq", "--", ...STAMPED_DIRS]);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.check) return check(opts);
  const stamp = build(opts);
  writeFileSync(join(ROOT, STAMP_PATH), serializeStamp(stamp));
  process.stdout.write(`build-district: wrote ${STAMP_PATH} (inputs ${stamp.input_sha256.slice(0, 12)})\n`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (err) {
    process.stderr.write(`build-district: ${err.message}\n`);
    process.exitCode = 2;
  }
}
