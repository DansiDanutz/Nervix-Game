#!/usr/bin/env node
/**
 * Render app/vercel.json for the Vercel front end of the public demo.
 *
 * The repository is public, so app/vercel.json proxies /api to a placeholder
 * origin (`.invalid` never resolves: an unrendered upload fails closed). This
 * script swaps in the real API origin from NERVIX_API_ORIGIN and drops the
 * build keys (framework, outputDirectory), because the built client is
 * uploaded as static files. See DEPLOY.md, "Front end on Vercel".
 *
 *   NERVIX_API_ORIGIN=https://<host>:10000 node scripts/deploy/vercel-config.mjs <dist-dir>
 *
 * Writes <dist-dir>/vercel.json. The origin is printed nowhere.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const API_ORIGIN_ENV = "NERVIX_API_ORIGIN";
export const API_ORIGIN_PLACEHOLDER = "https://nervix-api-origin.invalid";
const API_SOURCE = "/api/:path*";
const BUILD_ONLY_KEYS = new Set(["framework", "outputDirectory"]);
const REPO_CONFIG = fileURLToPath(new URL("../../app/vercel.json", import.meta.url));

export class VercelConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "VercelConfigError";
  }
}

/** A bare https origin (scheme, host, optional port); anything else is refused without echoing it. */
export function parseApiOrigin(value) {
  const invalid = () => new VercelConfigError(`${API_ORIGIN_ENV} must be a bare https origin such as https://host:10000`);
  if (typeof value !== "string" || value.trim() === "") throw invalid();
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw invalid();
  }
  const bare = url.pathname === "/" && !url.search && !url.hash && !url.username && !url.password;
  if (url.protocol !== "https:" || !bare || url.origin === API_ORIGIN_PLACEHOLDER) throw invalid();
  return url.origin;
}

/** A new config with the real API origin; the input is not changed. */
export function renderVercelConfig(config, origin) {
  const placeholder = `${API_ORIGIN_PLACEHOLDER}/api/:path*`;
  const api = config.rewrites?.find((r) => r.source === API_SOURCE && r.destination === placeholder);
  if (!api) throw new VercelConfigError(`app/vercel.json has no ${API_SOURCE} rewrite to the placeholder origin`);
  const rewrites = config.rewrites.map((r) => (r === api ? { ...r, destination: `${origin}/api/:path*` } : { ...r }));
  const kept = Object.entries(config).filter(([key]) => !BUILD_ONLY_KEYS.has(key));
  return { ...Object.fromEntries(kept), rewrites };
}

function main(argv, env) {
  const [dir] = argv;
  if (!dir) throw new VercelConfigError("usage: vercel-config.mjs <dist-dir>");
  const target = resolve(dir);
  if (!existsSync(join(target, "index.html"))) throw new VercelConfigError(`${target} is not a built client (no index.html)`);
  const origin = parseApiOrigin(env[API_ORIGIN_ENV]);
  const rendered = renderVercelConfig(JSON.parse(readFileSync(REPO_CONFIG, "utf8")), origin);
  writeFileSync(join(target, "vercel.json"), `${JSON.stringify(rendered, null, 2)}\n`);
  console.log(`vercel-config: wrote ${join(target, "vercel.json")}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2), process.env);
  } catch (err) {
    console.error(`vercel-config: ${err instanceof VercelConfigError ? err.message : err}`);
    process.exit(1);
  }
}
