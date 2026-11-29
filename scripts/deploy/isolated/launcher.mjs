#!/usr/bin/env node
/**
 * Nervix World isolated demo launcher: wait for dependencies, then run the
 * service in this same process.
 *
 *   node launcher.mjs [--wait unix:/abs/socket | --wait tcp:127.0.0.1:28810]... [--timeout-ms N] -- <entry.mjs> [args...]
 *
 * The sandbox (nervix-demo.sb) denies exec of anything but node, so the
 * dependency wait cannot be a shell loop: each --wait target is probed with a
 * plain connect until it accepts, then <entry.mjs> is imported here (no
 * child process). process.argv is rewritten to [node, entry, ...args] first,
 * with the entry's real path (ESM resolves the "current" symlink), so an
 * entry's "am I the main module" check sees itself. On timeout it exits
 * 1 and launchd (KeepAlive) starts it again after its ThrottleInterval.
 */

import { realpathSync } from "node:fs";
import net from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_TIMEOUT_MS = 120_000;
export const RETRY_MS = 500;
const CONNECT_TIMEOUT_MS = 2_000;

/** "unix:/p" -> { path }, "tcp:host:port" -> { host, port }; throws on anything else. */
export function parseTarget(spec) {
  if (spec.startsWith("unix:")) {
    const path = spec.slice("unix:".length);
    if (!path.startsWith("/")) throw new Error(`unix target must be an absolute path: ${spec}`);
    return Object.freeze({ kind: "unix", path, label: spec });
  }
  const match = /^tcp:([^:]+):(\d{1,5})$/.exec(spec);
  if (match) {
    const port = Number(match[2]);
    if (port < 1 || port > 65535) throw new Error(`bad port in ${spec}`);
    return Object.freeze({ kind: "tcp", host: match[1], port, label: spec });
  }
  throw new Error(`unknown wait target ${spec} (use unix:/path or tcp:host:port)`);
}

/** Parses the launcher's own arguments; everything after "--" belongs to the entry. */
export function parseArgs(argv) {
  const waits = [];
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let i = 0;
  for (; i < argv.length && argv[i] !== "--"; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined || value === "--") throw new Error(`${flag} needs a value`);
    if (flag === "--wait") waits.push(parseTarget(value));
    else if (flag === "--timeout-ms") {
      timeoutMs = Number(value);
      if (!Number.isInteger(timeoutMs) || timeoutMs < 0) throw new Error(`bad --timeout-ms ${value}`);
    } else throw new Error(`unknown option ${flag}`);
    i += 1;
  }
  const rest = argv.slice(i + 1);
  if (i >= argv.length || rest.length === 0) throw new Error("usage: launcher.mjs [--wait target]... [--timeout-ms N] -- <entry.mjs> [args...]");
  return Object.freeze({ waits: Object.freeze(waits), timeoutMs, entry: resolve(rest[0]), entryArgs: Object.freeze(rest.slice(1)) });
}

/** One connect attempt: resolves true when the target accepts, false otherwise. */
export function probe(target) {
  return new Promise((done) => {
    const socket = target.kind === "unix" ? net.connect({ path: target.path }) : net.connect({ host: target.host, port: target.port });
    const finish = (ok) => {
      socket.destroy();
      done(ok);
    };
    socket.setTimeout(CONNECT_TIMEOUT_MS, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Waits until every target accepts a connection; throws after timeoutMs. */
export async function waitForAll(waits, { timeoutMs = DEFAULT_TIMEOUT_MS, retryMs = RETRY_MS, now = Date.now, log = console.log } = {}) {
  const deadline = now() + timeoutMs;
  for (const target of waits) {
    let announced = false;
    while (!(await probe(target))) {
      if (now() >= deadline) throw new Error(`timed out after ${timeoutMs} ms waiting for ${target.label}`);
      if (!announced) log(`launcher: waiting for ${target.label}`);
      announced = true;
      await sleep(retryMs);
    }
    log(`launcher: ${target.label} is up`);
  }
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  await waitForAll(options.waits, { timeoutMs: options.timeoutMs });
  // The entry runs as if node had been started on it (real path: import.meta.url is one).
  const entry = realpathSync(options.entry);
  process.argv = [process.argv[0], entry, ...options.entryArgs];
  await import(pathToFileURL(entry).href);
}

/** True when node was started on this file, also through a symlink such as current/. */
function isMainModule() {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1] ?? "")).href;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(`launcher: ${error.message}`);
    process.exit(1);
  });
}
