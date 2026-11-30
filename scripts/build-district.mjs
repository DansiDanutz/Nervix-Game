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
 * --check is the determinism check: it needs the stamped files clean in git, hashes the inputs,
 * rebuilds, compares the whole fresh stamp with the committed one, then restores the stamped files
 * from git, so the tree ends as it started. --check cannot be combined with --rebake (a fresh
 * Cycles bake is not bit-reproducible).
 *
 * Exit codes: 0 reproducible (or built); 1 not reproducible, or inputs changed since the stamp;
 * 2 wrong Blender (the local one, or the one the stamp was built with); 3 the build or check could
 * not run (usage, a failed step, a dirty tree, git).
 *
 * Blender is $BLENDER or `blender` on PATH and must be REQUIRED_BLENDER. Temp files go to $TMPDIR.
 * Every step runs with --python-exit-code 1: Blender otherwise exits 0 when a script raises.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { BUILD_STEPS, REQUIRED_BLENDER, STAMP_PATH, computeStamp, hashInputs, serializeStamp } from "./build-stamp.mjs";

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
export const EXIT = { OK: 0, DIFFERS: 1, TOOLCHAIN: 2, FAILED: 3 };

/** A Blender version problem: exits EXIT.TOOLCHAIN, every other error EXIT.FAILED. */
export class ToolchainError extends Error {}

export function assertBlender(version) {
  if (version !== REQUIRED_BLENDER) throw new ToolchainError(`Blender ${version} found, the build needs ${REQUIRED_BLENDER} (set $BLENDER)`);
}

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

const inputLines = (stamp, inputs, verb) => {
  const recorded = new Map((stamp.inputs ?? []).map((i) => [i.path, i.sha256]));
  const changed = inputs.filter((i) => recorded.get(i.path) !== i.sha256).map((i) => `input ${i.path} ${verb}`);
  const removed = [...recorded.keys()].filter((p) => !inputs.some((i) => i.path === p)).map((p) => `input ${p} removed`);
  return [...changed, ...removed];
};

/**
 * Compare a fresh stamp with the committed one. Pure, so it is unit-tested. `before` is the inputs
 * hashed before the build ran ({inputs, input_sha256}); it tells inputs that changed since the stamp
 * (drift: rebuild and commit) from inputs the build itself rewrote differently (not reproducible).
 * Returns { code, lines } with an EXIT code.
 */
export function compareStamps(committed, fresh, before = fresh) {
  if (!committed) return { code: EXIT.DIFFERS, lines: [`no committed ${STAMP_PATH}: build without --check first`] };
  if (committed.blender_version !== fresh.blender_version) {
    return { code: EXIT.TOOLCHAIN, lines: [`${STAMP_PATH} was built with Blender ${committed.blender_version}, this is ${fresh.blender_version}`] };
  }
  if (committed.input_sha256 !== before.input_sha256) {
    return { code: EXIT.DIFFERS, lines: [...inputLines(committed, before.inputs, "changed since the stamp"),
      "inputs changed since the committed stamp: build without --check and commit first"] };
  }
  const rewritten = fresh.input_sha256 !== before.input_sha256 ? inputLines(before, fresh.inputs, "was rewritten differently by the build") : [];
  const differs = fresh.outputs.filter((o) => !(committed.outputs ?? []).some((c) => c.path === o.path && c.sha256 === o.sha256));
  const lines = [...rewritten, ...differs.map((o) => `${o.path} differs from ${STAMP_PATH}`)];
  return lines.length ? { code: EXIT.DIFFERS, lines: [...lines, "NOT reproducible"] } : { code: EXIT.OK, lines: ["reproducible"] };
}

function git(args) {
  const res = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  if (res.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr || res.error}`);
  return res.stdout;
}

function build(opts) {
  const version = blenderVersion();
  assertBlender(version);
  copyFileSync(join(ROOT, DISTRICT_BLEND), join(ROOT, SLICE_BLEND));
  for (const argv of plan(opts)) run(argv);
  return computeStamp(ROOT, { district: opts.district, blenderVersion: version });
}

const readCommitted = () => {
  const stampFile = join(ROOT, STAMP_PATH);
  return existsSync(stampFile) ? JSON.parse(readFileSync(stampFile, "utf8")) : null;
};

/** --check. `deps` is injectable so the clean-tree guard and the restore are unit-tested. */
export function check(opts, deps = { git, build, readCommitted, hashInputs: () => hashInputs(ROOT, opts.district) }) {
  // --untracked-files=all: the guard must see every file the restore's git clean would delete
  const dirty = deps.git(["status", "--porcelain", "--untracked-files=all", "--", ...STAMPED_DIRS]);
  if (dirty.trim()) throw new Error(`--check needs ${STAMPED_DIRS.join(", ")} clean in git (it restores them afterwards):\n${dirty}`);
  const committed = deps.readCommitted();
  try {
    const before = deps.hashInputs();
    const { code, lines } = compareStamps(committed, deps.build(opts), before);
    for (const line of lines) process.stdout.write(`build-district: ${line}\n`);
    return code;
  } finally {
    deps.git(["checkout", "--", ...STAMPED_DIRS]);
    deps.git(["clean", "-fdq", "--", ...STAMPED_DIRS]);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.check) return check(opts);
  const stamp = build(opts);
  writeFileSync(join(ROOT, STAMP_PATH), serializeStamp(stamp));
  process.stdout.write(`build-district: wrote ${STAMP_PATH} (inputs ${stamp.input_sha256.slice(0, 12)})\n`);
  return EXIT.OK;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (err) {
    process.stderr.write(`build-district: ${err.message}\n`);
    process.exitCode = err instanceof ToolchainError ? EXIT.TOOLCHAIN : EXIT.FAILED;
  }
}
