/**
 * B: the district build stamp (scripts/build-stamp.mjs) and the build plan (scripts/build-district.mjs).
 * Fixture trees are made in a temp dir; no Blender runs here.
 *
 * Run: node --test scripts/*.test.mjs
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { BUILD_STEPS, OUTPUTS, REQUIRED_BLENDER, STAMP_PATH, computeStamp, scriptClosure, stampInputs, verifyStamp } from "./build-stamp.mjs";
import { EXIT, ToolchainError, assertBlender, check, compareStamps, parseArgs, plan } from "./build-district.mjs";

const DISTRICT = "d_test";
const tempDirs = [];
after(() => { for (const d of tempDirs) rmSync(d, { recursive: true, force: true }); });

function put(root, path, text) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

/** A tree holding every input and output a build of DISTRICT touches. */
function fixtureTree() {
  const root = mkdtempSync(join(tmpdir(), "build-stamp-"));
  tempDirs.push(root);
  put(root, `shared/contracts/districts/${DISTRICT}.json`, "{}");
  put(root, "shared/contracts/house-plots.json", "{}");
  put(root, "blender/scenes/nervix_city_district_01.blend", "BLEND");
  put(root, "app/public/kits/k1/k1_pedestrian.glb", "GLB");
  for (const { script } of BUILD_STEPS) put(root, `blender/scripts/${script}`, "import os\nfrom shared_mod import x\n");
  put(root, "blender/scripts/shared_mod.py", "import bpy\nfrom deep_mod import y\n");
  put(root, "blender/scripts/deep_mod.py", "y = 1\n");
  put(root, "blender/scripts/unrelated_kit.py", "z = 1\n");
  put(root, "blender/textures/arrival/a.png", "A");
  put(root, "blender/textures/arrival/.DS_Store", "junk");
  put(root, "blender/textures/k3/not_read.png", "K3");
  put(root, "blender/assets/fountain/f.glb", "F");
  for (const out of OUTPUTS) put(root, out, `out:${out}`);
  return root;
}

const stampOf = (root) => computeStamp(root, { district: DISTRICT, blenderVersion: "5.3.0" });
const checks = (findings) => findings.map((f) => `${f.check} ${f.subject}`);

test("the script closure follows local imports transitively and skips unrelated modules", () => {
  const root = fixtureTree();
  const closure = scriptClosure(root);
  assert.ok(closure.includes("blender/scripts/shared_mod.py"));
  assert.ok(closure.includes("blender/scripts/deep_mod.py"));
  assert.ok(!closure.includes("blender/scripts/unrelated_kit.py"));
  assert.ok(!closure.some((p) => p.endsWith("/bpy.py") || p.endsWith("/os.py")));
});

test("inputs are sorted, include read dirs and skip dotfiles and unread texture sets", () => {
  const inputs = stampInputs(fixtureTree(), DISTRICT);
  assert.deepEqual(inputs, [...inputs].sort());
  assert.ok(inputs.includes("blender/textures/arrival/a.png"));
  assert.ok(inputs.includes("blender/assets/fountain/f.glb"));
  assert.ok(!inputs.some((p) => p.includes(".DS_Store") || p.includes("/k3/")));
});

test("a missing build input is an error, not a silently smaller stamp", () => {
  const root = fixtureTree();
  rmSync(join(root, "shared/contracts/house-plots.json"));
  assert.throws(() => stampInputs(root, DISTRICT), /build input missing: shared\/contracts\/house-plots.json/);
});

test("the stamp is deterministic and carries no timestamp", () => {
  const root = fixtureTree();
  const a = stampOf(root);
  assert.deepEqual(stampOf(root), a);
  assert.equal(a.contract, "district-build-stamp");
  assert.equal(a.outputs.length, OUTPUTS.length);
  assert.ok(!JSON.stringify(a).match(/\d{4}-\d{2}-\d{2}T/));
});

test("a fresh stamp verifies clean", () => {
  const root = fixtureTree();
  assert.deepEqual(verifyStamp(root, stampOf(root)), []);
});

test("a changed, added or removed input is stale", () => {
  const root = fixtureTree();
  const stamp = stampOf(root);
  put(root, "blender/scripts/deep_mod.py", "y = 2\n");
  put(root, "blender/textures/arrival/new.png", "N");
  rmSync(join(root, "blender/assets/fountain/f.glb"));
  assert.deepEqual(checks(verifyStamp(root, stamp)).sort(), [
    "build-stamp.stale blender/assets/fountain/f.glb",
    "build-stamp.stale blender/scripts/deep_mod.py",
    "build-stamp.stale blender/textures/arrival/new.png",
  ]);
});

test("an output edited or deleted outside the build is reported", () => {
  const root = fixtureTree();
  const stamp = stampOf(root);
  put(root, OUTPUTS[1], "hand edited");
  rmSync(join(root, OUTPUTS[0]));
  assert.deepEqual(checks(verifyStamp(root, stamp)).sort(), [
    `build-stamp.output ${OUTPUTS[0]}`,
    `build-stamp.output ${OUTPUTS[1]}`,
  ]);
});

test("a stamp missing an output path, or of the wrong contract, is invalid", () => {
  const root = fixtureTree();
  const stamp = stampOf(root);
  assert.deepEqual(checks(verifyStamp(root, { ...stamp, outputs: stamp.outputs.slice(1) })), [`build-stamp.invalid ${STAMP_PATH}`]);
  assert.deepEqual(checks(verifyStamp(root, { ...stamp, contract: "x" })), [`build-stamp.invalid ${STAMP_PATH}`]);
  assert.deepEqual(checks(verifyStamp(root, null)), [`build-stamp.invalid ${STAMP_PATH}`]);
});

test("a stamp built with another Blender is invalid", () => {
  const root = fixtureTree();
  const stamp = stampOf(root);
  assert.equal(stamp.blender_version, REQUIRED_BLENDER);
  assert.deepEqual(checks(verifyStamp(root, { ...stamp, blender_version: "4.2.0" })), [`build-stamp.invalid ${STAMP_PATH}`]);
});

test("every Blender step fails the build when its script raises", () => {
  for (const rebake of [false, true]) {
    for (const s of plan({ rebake })) assert.equal(s[s.indexOf("--python-exit-code") + 1], "1", s.join(" "));
  }
});

test("--check compares the whole stamp: toolchain, inputs, then outputs", () => {
  const root = fixtureTree();
  const stamp = stampOf(root);
  assert.deepEqual(compareStamps(stamp, stamp), { code: 0, lines: ["reproducible"] });
  assert.equal(compareStamps(null, stamp).code, 1);
  assert.equal(compareStamps({ ...stamp, blender_version: "4.2.0" }, stamp).code, 2);
  const oldInput = { ...stamp, input_sha256: "x", inputs: stamp.inputs.map((i, n) => (n ? i : { ...i, sha256: "x" })) };
  const inputs = compareStamps(oldInput, stamp);
  assert.equal(inputs.code, 1);
  assert.ok(inputs.lines.some((l) => l.includes(stamp.inputs[0].path) && l.includes("changed")), inputs.lines.join("\n"));
  const oldOutput = { ...stamp, outputs: stamp.outputs.map((o, n) => (n ? o : { ...o, sha256: "x" })) };
  assert.deepEqual(compareStamps(oldOutput, stamp), { code: 1, lines: [`${OUTPUTS[0]} differs from ${STAMP_PATH}`, "NOT reproducible"] });
});

test("--check reports an input the build rewrote differently as NOT reproducible, not as drift", () => {
  const root = fixtureTree();
  const stamp = stampOf(root);
  const fresh = { ...stamp, input_sha256: "y", inputs: stamp.inputs.map((i, n) => (n ? i : { ...i, sha256: "y" })) };
  const res = compareStamps(stamp, fresh, stamp);
  assert.equal(res.code, EXIT.DIFFERS);
  assert.ok(res.lines[0].includes(stamp.inputs[0].path) && res.lines[0].includes("rewritten"), res.lines.join("\n"));
  assert.equal(res.lines.at(-1), "NOT reproducible");
});

test("the build refuses any Blender but REQUIRED_BLENDER, as a toolchain error", () => {
  assert.doesNotThrow(() => assertBlender(REQUIRED_BLENDER));
  assert.throws(() => assertBlender("4.2.0"), (err) => err instanceof ToolchainError && /needs 5\.3\.0/.test(err.message));
});

const fakeCheck = ({ dirty = "", buildThrows = false } = {}) => {
  const root = fixtureTree();
  const stamp = stampOf(root);
  const calls = [];
  const deps = {
    git: (args) => { calls.push(args.join(" ")); return args[0] === "status" ? dirty : ""; },
    build: () => { calls.push("build"); if (buildThrows) throw new Error("step failed"); return stamp; },
    readCommitted: () => stamp,
    hashInputs: () => ({ inputs: stamp.inputs, input_sha256: stamp.input_sha256 }),
  };
  return { calls, run: () => check({ district: "nervix_city_district_01" }, deps) };
};
const RESTORE = ["checkout -- app/public/slice blender/textures blender/assets", "clean -fdq -- app/public/slice blender/textures blender/assets"];

test("--check refuses a dirty tree before building, and the guard sees untracked files", () => {
  const { calls, run } = fakeCheck({ dirty: "?? blender/textures/arrival/new.png\n" });
  assert.throws(run, /clean in git/);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith("status --porcelain --untracked-files=all --"), calls[0]);
});

test("--check restores the stamped dirs after a build, and after a failed one", () => {
  const ok = fakeCheck();
  assert.equal(ok.run(), EXIT.OK);
  assert.deepEqual(ok.calls.slice(1), ["build", ...RESTORE]);
  const failed = fakeCheck({ buildThrows: true });
  assert.throws(failed.run, /step failed/);
  assert.deepEqual(failed.calls.slice(1), ["build", ...RESTORE]);
});

test("the build plan reuses the atlas by default and bakes only with --rebake", () => {
  const steps = plan(parseArgs(["nervix_city_district_01"]));
  assert.equal(steps.length, BUILD_STEPS.length);
  const bake = steps.find((s) => s.includes("blender/scripts/arrival_bake.py"));
  assert.deepEqual(bake.slice(-2), ["--", "--reuse"]);
  const rebake = plan(parseArgs(["nervix_city_district_01", "--rebake"])).filter((s) => s.includes("blender/scripts/arrival_bake.py"));
  assert.equal(rebake.length, 8);
  assert.ok(rebake.every((s) => !s.includes("--reuse") && s.includes("--samples")));
  assert.deepEqual(rebake.map((s) => s[s.indexOf("--part") + 1]), ["0", "1", "2", "3", "4", "5", "6", "7"]);
  const exports = steps.filter((s) => s.some((a) => a.includes("export_")));
  assert.ok(exports.every((s) => s.includes("blender/scenes/nervix_city_slice_01.blend")));
});

test("the build CLI rejects unknown districts and flags", () => {
  assert.throws(() => parseArgs([]), /usage/);
  assert.throws(() => parseArgs(["nervix_city_district_01", "--fast"]), /usage/);
  assert.throws(() => parseArgs(["district_02"]), /no build pipeline/);
  assert.throws(() => parseArgs(["nervix_city_district_01", "--check", "--rebake"]), /cannot be combined/);
});
