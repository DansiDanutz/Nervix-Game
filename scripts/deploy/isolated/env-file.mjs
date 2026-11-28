#!/usr/bin/env node
/**
 * Nervix World isolated demo: build a node --env-file from a LaunchAgent's
 * EnvironmentVariables, with overrides. Values are never printed.
 *
 *   plutil -extract EnvironmentVariables json -o - old.plist \
 *     | node env-file.mjs [--set KEY=VALUE]... [--unset KEY]... > api.env
 *
 * Input is a JSON object of strings on stdin ("{}" for none). Output is one
 * KEY='value' line per variable, sorted. A value with a newline, or with all
 * three quote characters, is refused (node's env-file parser cannot hold it).
 */

import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const QUOTES = Object.freeze(["'", '"', "`"]);

/** Parses --set/--unset arguments into frozen { set, unset }. */
export function parseArgs(argv) {
  const set = {};
  const unset = [];
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag === "--set") {
      const at = value.indexOf("=");
      if (at < 1) throw new Error("--set needs KEY=VALUE");
      set[value.slice(0, at)] = value.slice(at + 1);
    } else if (flag === "--unset") unset.push(value);
    else throw new Error(`unknown option ${flag}`);
  }
  return Object.freeze({ set: Object.freeze(set), unset: Object.freeze(unset) });
}

/** The merged variables: base, minus unset, plus set (set wins). */
export function mergeEnv(base, { set = {}, unset = [] } = {}) {
  if (base === null || typeof base !== "object" || Array.isArray(base)) throw new Error("environment must be a JSON object");
  const merged = Object.fromEntries(Object.entries(base).filter(([key]) => !unset.includes(key)));
  return Object.freeze({ ...merged, ...set });
}

/** One env-file line; throws naming the key only. */
export function formatLine(key, value) {
  if (!KEY_RE.test(key)) throw new Error(`invalid variable name ${JSON.stringify(key)}`);
  if (typeof value !== "string") throw new Error(`${key} is not a string`);
  if (/[\r\n]/.test(value)) throw new Error(`${key} has a newline; not representable in an env file`);
  const quote = QUOTES.find((q) => !value.includes(q));
  if (!quote) throw new Error(`${key} contains every quote character; not representable in an env file`);
  return `${key}=${quote}${value}${quote}`;
}

export function renderEnvFile(env) {
  return `${Object.keys(env).sort().map((key) => formatLine(key, env[key])).join("\n")}\n`;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const text = (await readStdin()).trim();
  let base;
  try {
    base = JSON.parse(text || "{}");
  } catch {
    throw new Error("stdin is not JSON");
  }
  process.stdout.write(renderEnvFile(mergeEnv(base, options)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`env-file: ${error.message}`);
    process.exit(1);
  });
}
