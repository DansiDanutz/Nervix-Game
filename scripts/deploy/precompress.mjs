#!/usr/bin/env node
/**
 * Writes <file>.br and <file>.gz next to every compressible file of the built
 * client, for scripts/deploy/serve.mjs to send to clients that accept them.
 * Run by install.sh right after `vite build`; dependency-free (node:zlib).
 *
 * - Only build outputs that compress well (COMPRESSIBLE); images, audio and
 *   video are already compressed.
 * - A copy is kept only when it is smaller than the original.
 * - Copies newer than their source are left alone, so a re-run is cheap.
 *
 *   node scripts/deploy/precompress.mjs /abs/app/dist
 */

import { readdir, readFile, stat, writeFile, rm } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { brotliCompress, gzip, constants } from "node:zlib";

export const COMPRESSIBLE = Object.freeze(new Set([".glb", ".js", ".css", ".wasm", ".json", ".bin"]));
/** Below this, the headers cost more than compression saves. */
export const MIN_BYTES = 1024;
/** A copy must save at least this share of the original to be worth a second file. */
const MIN_SAVING = 0.05;
const GZIP_LEVEL = 9;

const brotli = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

export const ENCODERS = Object.freeze([
  Object.freeze({ suffix: ".br", encode: (data) => brotli(data, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
    },
  }) }),
  Object.freeze({ suffix: ".gz", encode: (data) => gzipAsync(data, { level: GZIP_LEVEL }) }),
]);

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

const mtimeOf = (path) => stat(path).then((s) => s.mtimeMs, () => null);

/** Compresses one file with every encoder; returns the copies it wrote. */
async function compressFile(path, size) {
  const sourceTime = await mtimeOf(path);
  const written = [];
  let data = null;
  for (const { suffix, encode } of ENCODERS) {
    const target = path + suffix;
    const targetTime = await mtimeOf(target);
    if (targetTime !== null && targetTime >= sourceTime) continue;
    data ??= await readFile(path);
    const packed = await encode(data);
    if (packed.length > size * (1 - MIN_SAVING)) {
      await rm(target, { force: true });
      continue;
    }
    await writeFile(target, packed);
    written.push(Object.freeze({ path: target, bytes: packed.length, original: size }));
  }
  return written;
}

/** Precompresses every eligible file under `dir`; resolves to the copies written this run. */
export async function precompressDir(dir) {
  const root = resolve(dir);
  const written = [];
  for await (const path of walk(root)) {
    if (!COMPRESSIBLE.has(extname(path).toLowerCase())) continue;
    const { size } = await stat(path);
    if (size < MIN_BYTES) continue;
    written.push(...(await compressFile(path, size)));
  }
  return written;
}

const kb = (n) => `${(n / 1024).toFixed(0)} KiB`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = process.argv[2];
  if (!dir) {
    process.stderr.write("usage: precompress.mjs <dist dir>\n");
    process.exit(2);
  }
  precompressDir(dir)
    .then((written) => {
      for (const w of written) process.stdout.write(`precompress: ${w.path} ${kb(w.original)} -> ${kb(w.bytes)}\n`);
      process.stdout.write(`precompress: ${written.length} files written\n`);
    })
    .catch((error) => {
      process.stderr.write(`precompress failed: ${error.message}\n`);
      process.exit(1);
    });
}
