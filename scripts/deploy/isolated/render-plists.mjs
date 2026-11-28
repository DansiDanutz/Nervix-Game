#!/usr/bin/env node
/**
 * Nervix World isolated demo: render the LaunchDaemon templates.
 *
 *   node render-plists.mjs <templates-dir> <out-dir> KEY=VALUE...
 *
 * Every *.plist.template in <templates-dir> becomes <out-dir>/<name>.plist,
 * with each @KEY@ replaced by its value. It fails on a placeholder without a
 * value, on an unused value, and on values that would need XML escaping
 * (paths and ports never do). Prints the rendered file names.
 */

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const KEY_RE = /^[A-Z][A-Z0-9_]*$/;
const PLACEHOLDER_RE = /@([A-Z][A-Z0-9_]*)@/g;
const XML_SPECIAL_RE = /[&<>"']/;
const SUFFIX = ".plist.template";

export function parseValues(pairs) {
  const values = {};
  for (const pair of pairs) {
    const at = pair.indexOf("=");
    const key = pair.slice(0, at);
    const value = pair.slice(at + 1);
    if (at < 1 || !KEY_RE.test(key)) throw new Error(`bad KEY=VALUE: ${pair}`);
    if (XML_SPECIAL_RE.test(value) || /[\r\n]/.test(value)) throw new Error(`${key} has characters that cannot go into a plist unescaped`);
    values[key] = value;
  }
  return Object.freeze(values);
}

/** Renders one template; returns { text, used } or throws on a missing value. */
export function renderTemplate(template, values) {
  const used = new Set();
  const missing = new Set();
  const text = template.replace(PLACEHOLDER_RE, (_, key) => {
    if (!(key in values)) {
      missing.add(key);
      return "";
    }
    used.add(key);
    return values[key];
  });
  if (missing.size > 0) throw new Error(`no value for ${[...missing].join(", ")}`);
  return Object.freeze({ text, used: Object.freeze([...used]) });
}

export async function renderAll(templatesDir, outDir, values) {
  const names = (await readdir(templatesDir)).filter((n) => n.endsWith(SUFFIX)).sort();
  if (names.length === 0) throw new Error(`no ${SUFFIX} files in ${templatesDir}`);
  await mkdir(outDir, { recursive: true });
  const used = new Set();
  const written = [];
  for (const name of names) {
    const rendered = renderTemplate(await readFile(join(templatesDir, name), "utf8"), values);
    rendered.used.forEach((key) => used.add(key));
    const out = join(outDir, name.slice(0, -".template".length));
    await writeFile(out, rendered.text, { mode: 0o644 });
    written.push(out);
  }
  const unused = Object.keys(values).filter((key) => !used.has(key));
  if (unused.length > 0) throw new Error(`values not used by any template: ${unused.join(", ")}`);
  return Object.freeze(written);
}

async function main(argv = process.argv.slice(2)) {
  const [templatesDir, outDir, ...pairs] = argv;
  if (!templatesDir || !outDir) throw new Error("usage: render-plists.mjs <templates-dir> <out-dir> KEY=VALUE...");
  const written = await renderAll(templatesDir, outDir, parseValues(pairs));
  console.log(written.join("\n"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`render-plists: ${error.message}`);
    process.exit(1);
  });
}
