#!/usr/bin/env node
/**
 * The public demo's origin, found on the machine instead of written into
 * this public repository.
 *
 *   node scripts/deploy/public-origin.mjs <funnel-port>
 *
 * Prints NERVIX_PUBLIC_ORIGIN when it is set, else https://<this machine's
 * Tailscale DNS name>:<port> from `tailscale status --json`. TAILSCALE_BIN
 * names the tailscale binary (default: tailscale on PATH, then the macOS app).
 * Errors name the variable or step that failed, never a value.
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PUBLIC_ORIGIN_ENV = "NERVIX_PUBLIC_ORIGIN";
const MAC_APP_TAILSCALE = "/Applications/Tailscale.app/Contents/MacOS/Tailscale";
const TAILSCALE_TIMEOUT_MS = 10_000;
const MAX_PORT = 65_535;

export class PublicOriginError extends Error {
  constructor(message) {
    super(message);
    this.name = "PublicOriginError";
  }
}

/** A bare https origin (scheme, host, optional port), or an error naming `name`. */
export function parseHttpsOrigin(value, name) {
  const invalid = () => new PublicOriginError(`${name} must be a bare https origin such as https://host:10000`);
  if (typeof value !== "string" || value.trim() === "") throw invalid();
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw invalid();
  }
  const bare = url.pathname === "/" && !url.search && !url.hash && !url.username && !url.password;
  if (url.protocol !== "https:" || !bare) throw invalid();
  return url.origin;
}

function parsePort(port) {
  const n = Number(port);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PORT) throw new PublicOriginError("funnel port must be an integer from 1 to 65535");
  return n;
}

/** https://<Self.DNSName>:<port> from `tailscale status --json` output. */
export function originFromTailscaleStatus(statusJson, port) {
  const p = parsePort(port);
  let dnsName;
  try {
    dnsName = JSON.parse(statusJson)?.Self?.DNSName;
  } catch {
    throw new PublicOriginError("tailscale status --json did not answer JSON");
  }
  const host = typeof dnsName === "string" ? dnsName.replace(/\.$/, "") : "";
  if (host === "") throw new PublicOriginError("tailscale status --json has no Self.DNSName (is Tailscale logged in?)");
  return parseHttpsOrigin(`https://${host}:${p}`, "the Tailscale DNS name");
}

function tailscaleCandidates(env) {
  return env.TAILSCALE_BIN ? [env.TAILSCALE_BIN] : ["tailscale", MAC_APP_TAILSCALE];
}

function readTailscaleStatus(env) {
  for (const bin of tailscaleCandidates(env)) {
    try {
      return execFileSync(bin, ["status", "--json"], { encoding: "utf8", timeout: TAILSCALE_TIMEOUT_MS, stdio: ["ignore", "pipe", "ignore"] });
    } catch (err) {
      if (err.code !== "ENOENT") throw new PublicOriginError("tailscale status --json failed (is Tailscale running?)");
    }
  }
  throw new PublicOriginError(`tailscale not found; install it or set ${PUBLIC_ORIGIN_ENV}`);
}

export function resolvePublicOrigin(port, env) {
  if (env[PUBLIC_ORIGIN_ENV]) {
    parsePort(port);
    return parseHttpsOrigin(env[PUBLIC_ORIGIN_ENV], PUBLIC_ORIGIN_ENV);
  }
  return originFromTailscaleStatus(readTailscaleStatus(env), port);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [port] = process.argv.slice(2);
    if (port === undefined) throw new PublicOriginError("usage: public-origin.mjs <funnel-port>");
    console.log(resolvePublicOrigin(port, process.env));
  } catch (err) {
    console.error(`public-origin: ${err instanceof PublicOriginError ? err.message : err}`);
    process.exit(1);
  }
}
