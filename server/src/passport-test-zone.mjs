/**
 * Test-only website-check dependencies for the browser E2E (M14-lite).
 *
 * The Playwright suite runs the real server process, so it cannot inject a
 * resolver in code the way the in-process tests do. With NODE_ENV=test and
 * NERVIX_PASSPORT_TEST_ZONE naming a JSON file `{ "txt": { "<name>": [["..."]] } }`,
 * the DNS TXT proof reads that file (on every lookup, so a test can publish a
 * record after it sees the token), and nothing reaches the network: the
 * homepage lookup always answers ENOTFOUND and the transport refuses.
 *
 * Outside a test run, and always on the public demo, the variable is ignored
 * and the real SSRF-guarded deps (passport-fetch.mjs) are used.
 */

import { readFile } from "node:fs/promises";
import { FETCH_LIMITS } from "./passport-config.mjs";
import { publicDemoEnabled } from "./public-demo.mjs";

const ZONE_ENV = "NERVIX_PASSPORT_TEST_ZONE";

const dnsError = (code) => Object.assign(new Error(`test zone ${code}`), { code });

const isRecordSet = (value) => Array.isArray(value) && value.every((r) => Array.isArray(r) && r.every((s) => typeof s === "string"));

async function readZoneTxt(path, name) {
  let zone;
  try {
    zone = JSON.parse(await readFile(path, "utf8"));
  } catch {
    throw dnsError("ESERVFAIL_ZONE"); // unreadable zone: the probe reports dns_failed
  }
  const records = zone?.txt?.[name];
  if (records === undefined) throw dnsError("ENODATA");
  if (!isRecordSet(records)) throw dnsError("EBADRESP");
  return records;
}

/** The zone-file website deps for a test run, else null. */
export function testZoneWebsiteDeps(env = process.env) {
  const e = env ?? {};
  const path = String(e[ZONE_ENV] ?? "").trim();
  if (e.NODE_ENV !== "test" || path === "" || publicDemoEnabled(e)) return null;
  return Object.freeze({
    limits: FETCH_LIMITS,
    resolveTxt: (name) => readZoneTxt(path, name),
    lookup: async () => {
      throw dnsError("ENOTFOUND");
    },
    transport: async () => {
      throw new Error("the test zone never opens a connection");
    },
  });
}
