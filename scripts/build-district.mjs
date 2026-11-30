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
 * 3. Writes app/public/slice/build-stamp.json. With --check it writes nothing and exits 1 when
 *    the outputs differ from the committed stamp (the determinism check: build twice, compare).
 *
 * Blender is $BLENDER or `blender` on PATH. Blender's temp files go to $TMPDIR.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { BUILD_STEPS, STAMP_PATH, computeStamp, serializeStamp } from "./build-stamp.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DISTRICT_BLEND = "blender/scenes/nervix_city_district_01.blend";
const SLICE_BLEND = "blender/scenes/nervix_city_slice_01.blend";
/** Districts this pipeline builds. A new district adds its entry here with its own blend pair. */
const BUILDABLE = new Set(["nervix_city_district_01"]);
const BAKE_ARGS = ["--size", "2048", "--samples", "48"];
const BAKE_PARTS = 8;

export function parseArgs(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const ids = argv.filter((a) => !a.startsWith("--"));
  const unknown = [...flags].filter((f) => f !== "--check" && f !== "--rebake");
  if (ids.length !== 1 || unknown.length) throw new Error("usage: build-district.mjs <district-id> [--check] [--rebake]");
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
    "--background", "--factory-startup",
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

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const version = blenderVersion();
  copyFileSync(join(ROOT, DISTRICT_BLEND), join(ROOT, SLICE_BLEND));
  for (const argv of plan(opts)) run(argv);
  const stamp = computeStamp(ROOT, { district: opts.district, blenderVersion: version });
  const text = serializeStamp(stamp);
  const stampFile = join(ROOT, STAMP_PATH);
  if (!opts.check) {
    writeFileSync(stampFile, text);
    process.stdout.write(`build-district: wrote ${STAMP_PATH} (inputs ${stamp.input_sha256.slice(0, 12)})\n`);
    return 0;
  }
  const committed = existsSync(stampFile) ? JSON.parse(readFileSync(stampFile, "utf8")) : null;
  const differs = stamp.outputs.filter((o) => !committed?.outputs.some((c) => c.path === o.path && c.sha256 === o.sha256));
  for (const o of differs) process.stderr.write(`build-district: ${o.path} differs from ${STAMP_PATH}\n`);
  process.stdout.write(differs.length ? "build-district: NOT reproducible\n" : "build-district: reproducible\n");
  return differs.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (err) {
    process.stderr.write(`build-district: ${err.message}\n`);
    process.exitCode = 2;
  }
}
