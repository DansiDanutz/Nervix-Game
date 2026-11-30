#!/usr/bin/env node
/**
 * The lane check: a pull request declares its lanes in its body (`Lane: client, docs`) and every
 * file it changes must belong to one of them. Lanes and their paths are in .github/lanes.json;
 * docs/operating-model.md explains them.
 *
 *   node scripts/lane-check.mjs --body-file <pr-body.md> --files-file <changed-paths.txt> [--lanes <lanes.json>]
 *
 * Findings: lane.missing (no declaration), lane.unknown (a declared lane that is not defined),
 * lane.unused (a declared lane no changed file belongs to), lane.undeclared (a file in a lane the
 * body does not declare), lane.unowned (a file no rule matches: add a rule).
 * Files a "*" rule matches (shared records such as PROGRESS.md) may change under any lane.
 * Exit 0 when clean, 1 with findings, 2 on bad usage.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SHARED = "*";
const DECLARATION = /^\W*lane\W*:\**\s*(.+)$/im;

/** A glob over repo-relative paths: `**` crosses folders, `*` does not. */
function globToRegExp(pattern) {
  const body = pattern
    .split("**")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*"))
    .join(".*");
  return new RegExp(`^${body}$`);
}

export function loadLanes(path) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  if (data?.contract !== "lanes" || data?.version !== 1 || !data.lanes || !Array.isArray(data.rules)) {
    throw new Error(`${path}: not a lanes v1 file`);
  }
  const rules = data.rules.map(({ pattern, lane }) => {
    if (lane !== SHARED && !Object.hasOwn(data.lanes, lane)) throw new Error(`rule ${pattern} names undefined lane "${lane}"`);
    return Object.freeze({ pattern, lane, regex: globToRegExp(pattern) });
  });
  return Object.freeze({ names: Object.freeze(Object.keys(data.lanes)), rules: Object.freeze(rules) });
}

/** The lane of a path: a lane name, "*" for a shared record, or null when no rule matches. */
export function laneOf(lanes, path) {
  return lanes.rules.find((r) => r.regex.test(path))?.lane ?? null;
}

/** Lane names from the first `Lane:` line of a pull request body, lower-cased; [] when absent or still the template placeholder. */
export function parseDeclaredLanes(body) {
  const match = (body ?? "").match(DECLARATION);
  if (!match || match[1].trim().startsWith("<")) return [];
  return match[1].split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

const finding = (check, subject, message) => ({ check, subject, message });

export function checkPullRequest(lanes, { body, files }) {
  const declared = parseDeclaredLanes(body);
  if (!declared.length) return [finding("lane.missing", "body", "add a line `Lane: <lane>[, <lane>]` to the pull request description")];
  const unknown = declared.filter((l) => !lanes.names.includes(l))
    .map((l) => finding("lane.unknown", l, `not a lane; known: ${lanes.names.join(", ")}`));
  const owned = files.map((f) => ({ file: f, lane: laneOf(lanes, f) }));
  const unowned = owned.filter((o) => o.lane === null)
    .map((o) => finding("lane.unowned", o.file, "no rule in .github/lanes.json matches this path"));
  const undeclared = owned.filter((o) => o.lane && o.lane !== SHARED && !declared.includes(o.lane))
    .map((o) => finding("lane.undeclared", o.file, `belongs to lane ${o.lane}, which the pull request does not declare`));
  const used = new Set(owned.map((o) => o.lane));
  const onlyShared = owned.every((o) => o.lane === SHARED);
  const unused = onlyShared ? [] : declared.filter((l) => lanes.names.includes(l) && !used.has(l))
    .map((l) => finding("lane.unused", l, "declared, but no changed file belongs to it"));
  return [...unknown, ...unused, ...undeclared, ...unowned];
}

function parseArgs(argv) {
  const opts = { lanes: join(ROOT, ".github/lanes.json") };
  const keys = { "--body-file": "body", "--files-file": "files", "--lanes": "lanes" };
  for (let i = 0; i < argv.length; i += 2) {
    const key = keys[argv[i]];
    if (!key || argv[i + 1] === undefined) throw new Error("usage: lane-check.mjs --body-file <path> --files-file <path> [--lanes <path>]");
    opts[key] = argv[i + 1];
  }
  if (!opts.body || !opts.files) throw new Error("usage: lane-check.mjs --body-file <path> --files-file <path> [--lanes <path>]");
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const lanes = loadLanes(opts.lanes);
  const body = readFileSync(opts.body, "utf8");
  const files = readFileSync(opts.files, "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
  const findings = checkPullRequest(lanes, { body, files });
  for (const f of findings) process.stderr.write(`${f.check} ${f.subject}: ${f.message}\n`);
  if (findings.length) return 1;
  process.stdout.write(`lane-check: OK (${parseDeclaredLanes(body).join(", ")}; ${files.length} files)\n`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (err) {
    process.stderr.write(`lane-check: ${err.message}\n`);
    process.exitCode = 2;
  }
}
