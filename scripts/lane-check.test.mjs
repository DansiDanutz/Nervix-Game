/**
 * The lane check (scripts/lane-check.mjs): every pull request declares its lanes, and every changed
 * file must belong to a declared lane (or be a shared record). See docs/operating-model.md.
 *
 * Run: node --test scripts/*.test.mjs
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { checkPullRequest, laneOf, loadLanes, parseDeclaredLanes } from "./lane-check.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCRIPT = join(ROOT, "scripts/lane-check.mjs");
const lanes = loadLanes(join(ROOT, ".github/lanes.json"));
const tempDirs = [];
after(() => { for (const d of tempDirs) rmSync(d, { recursive: true, force: true }); });

const checks = (findings) => findings.map((f) => `${f.check} ${f.subject}`).sort();

test("paths map to the first matching rule", () => {
  assert.equal(laneOf(lanes, "app/src/App.tsx"), "client");
  assert.equal(laneOf(lanes, "app/public/slice/manifest.json"), "world-art");
  assert.equal(laneOf(lanes, "server/src/auth.mjs"), "server");
  assert.equal(laneOf(lanes, "shared/contracts/house-plots.json"), "contracts");
  assert.equal(laneOf(lanes, "blender/scripts/arrival_bake.py"), "world-art");
  assert.equal(laneOf(lanes, "scripts/check-world.mjs"), "tooling");
  assert.equal(laneOf(lanes, ".github/workflows/ci.yml"), "tooling");
  assert.equal(laneOf(lanes, "docs/BUILD_PLAN.md"), "docs");
  assert.equal(laneOf(lanes, "AGENTS.md"), "docs");
  assert.equal(laneOf(lanes, "docs/evidence/q1/frame.png"), "*");
  assert.equal(laneOf(lanes, "PROGRESS.md"), "*");
});

test("a root-only glob does not match nested files, and an unmatched path has no lane", () => {
  assert.equal(laneOf(lanes, "docs/notes/x.md"), "docs");
  assert.equal(laneOf(lanes, "unknown/file.txt"), null);
  assert.equal(laneOf(lanes, "Makefile"), null);
});

test("every tracked file in the repository has a lane", () => {
  const files = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
  const unowned = files.filter((f) => laneOf(lanes, f) === null);
  assert.deepEqual(unowned, [], "add a rule to .github/lanes.json for these paths");
});

test("the lane declaration is read from the pull request body", () => {
  assert.deepEqual(parseDeclaredLanes("Summary\n\nLane: client, docs\n"), ["client", "docs"]);
  assert.deepEqual(parseDeclaredLanes("**Lane:** world-art"), ["world-art"]);
  assert.deepEqual(parseDeclaredLanes("lane:   Server ,contracts"), ["server", "contracts"]);
  assert.deepEqual(parseDeclaredLanes("no declaration here"), []);
  assert.deepEqual(parseDeclaredLanes(null), []);
  assert.deepEqual(parseDeclaredLanes("Lane: <one or more of: client, docs>"), [], "the unfilled template placeholder is no declaration");
});

test("a pull request inside its declared lanes passes", () => {
  const files = ["app/src/App.tsx", "app/e2e/arrival.spec.ts", "PROGRESS.md", "docs/evidence/q1/a.png"];
  assert.deepEqual(checkPullRequest(lanes, { body: "Lane: client", files }), []);
});

test("a missing, unknown or unused lane is reported", () => {
  assert.deepEqual(checks(checkPullRequest(lanes, { body: "", files: ["app/src/a.ts"] })), ["lane.missing body"]);
  assert.deepEqual(checks(checkPullRequest(lanes, { body: "Lane: client, art", files: ["app/src/a.ts"] })), ["lane.unknown art"]);
  assert.deepEqual(checks(checkPullRequest(lanes, { body: "Lane: client, server", files: ["app/src/a.ts"] })), ["lane.unused server"]);
});

test("a file outside the declared lanes, or with no lane, is reported", () => {
  const files = ["app/src/a.ts", "server/src/b.mjs", "Makefile"];
  assert.deepEqual(checks(checkPullRequest(lanes, { body: "Lane: client", files })), [
    "lane.undeclared server/src/b.mjs",
    "lane.unowned Makefile",
  ]);
});

test("a pull request that only updates shared records still needs a lane but may use any", () => {
  assert.deepEqual(checks(checkPullRequest(lanes, { body: "Lane: docs", files: ["STATUS.md"] })), []);
});

test("loadLanes rejects a rule that names a lane it does not define", () => {
  const dir = mkdtempSync(join(tmpdir(), "lanes-"));
  tempDirs.push(dir);
  const path = join(dir, "lanes.json");
  writeFileSync(path, JSON.stringify({ contract: "lanes", version: 1, lanes: { a: "x" }, rules: [{ pattern: "x/**", lane: "b" }] }));
  assert.throws(() => loadLanes(path), /rule x\/\*\* names undefined lane "b"/);
  writeFileSync(path, JSON.stringify({ contract: "other", version: 1, lanes: {}, rules: [] }));
  assert.throws(() => loadLanes(path), /not a lanes v1 file/);
});

test("the CLI exits 1 with findings and 0 when clean", () => {
  const dir = mkdtempSync(join(tmpdir(), "lane-cli-"));
  tempDirs.push(dir);
  const body = join(dir, "body.md");
  const files = join(dir, "files.txt");
  writeFileSync(files, "app/src/a.ts\nserver/b.mjs\n");
  writeFileSync(body, "Lane: client\n");
  const bad = spawnSync(process.execPath, [SCRIPT, "--body-file", body, "--files-file", files], { encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /lane\.undeclared server\/b\.mjs/);
  writeFileSync(body, "Lane: client, server\n");
  const good = spawnSync(process.execPath, [SCRIPT, "--body-file", body, "--files-file", files], { encoding: "utf8" });
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /lane-check: OK \(client, server; 2 files\)/);
});
