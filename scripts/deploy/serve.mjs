#!/usr/bin/env node
/**
 * Nervix World public demo web server (no dependencies: node:http, node:net, node:fs).
 *
 * - Serves the built client (app/dist) with an SPA fallback to index.html.
 * - Proxies /api/* to the API with the /api prefix stripped (as app/vite.config.ts does).
 * - Proxies /presence WebSocket upgrades to the API by raw socket piping.
 * - Overwrites X-Forwarded-For with one address: the socket address, or, when
 *   the socket is loopback (tailscaled's Funnel proxy), the right-most entry
 *   that hop wrote. Client-written entries are never forwarded.
 * - Opens nothing on the API past the per-client and total limits of
 *   proxy-limits.mjs, counted under that same address: 429 or 503 with
 *   Retry-After instead.
 * - Adds security headers (CSP, nosniff, Referrer-Policy, frame-ancestors none).
 * - Sends <file>.br / <file>.gz (written by precompress.mjs) to clients that
 *   accept them, with Content-Encoding, Vary: Accept-Encoding, a per-encoding
 *   ETag and X-Decoded-Content-Length (the client's loading bar total).
 * - Binds 127.0.0.1 only. Tailscale Funnel is the only public entry.
 *
 *   SERVE_PORT=28811 API_URL=http://127.0.0.1:28810 DIST_DIR=/abs/app/dist node scripts/deploy/serve.mjs
 */

import http from "node:http";
import net from "node:net";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { COMPRESSIBLE } from "./precompress.mjs";
import { createProxyLimits } from "./proxy-limits.mjs";

export const BIND_HOST = "127.0.0.1";
export const DEFAULT_SERVE_PORT = 28811;
export const DEFAULT_API_URL = "http://127.0.0.1:28810";
export const DEFAULT_DIST_DIR = fileURLToPath(new URL("../../app/dist", import.meta.url));
/** Largest request body proxied to the API (the API reads JSON bodies whole). */
export const MAX_BODY_BYTES = 256 * 1024;
/** Whole-request, header, and upstream API deadlines (Node's defaults are minutes); upgrades are not affected. */
export const REQUEST_TIMEOUT_MS = 30_000;
export const HEADERS_TIMEOUT_MS = 15_000;
export const DEFAULT_API_PROXY_TIMEOUT_MS = 30_000;
export const DEFAULT_TRUST_PROXY = Object.freeze({ trustVercelForwardedFor: false, trustedProxyHops: 1 });
const MAX_API_PROXY_TIMEOUT_MS = 300_000;
const MAX_TRUSTED_PROXY_HOPS = 5;
const ON_VALUES = new Set(["1", "true", "on"]);
/** Seconds a client refused by a limit is told to wait: places free as soon as a request is answered. */
export const RETRY_AFTER_SECONDS = 1;
/** What the proxy answers when it will not open more on the API, by the reason proxy-limits.mjs gives. */
const LIMIT_REFUSALS = Object.freeze({
  client: Object.freeze({ status: 429, reason: "Too Many Requests", text: "too many requests in flight from this address" }),
  busy: Object.freeze({ status: 503, reason: "Service Unavailable", text: "busy, retry shortly" }),
});
const PRESENCE_PATH = "/presence";
const API_PREFIX = "/api";
const IMMUTABLE = "public, max-age=31536000, immutable";
const REVALIDATE = "no-cache";
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const HOP_BY_HOP = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "te", "trailer", "upgrade", "proxy-authorization", "proxy-authenticate"]);

export const CONTENT_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".ktx2": "image/ktx2",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
});

/**
 * The CSP the client needs: same-origin scripts, plus 'wasm-unsafe-eval' for
 * the meshopt decoder drei's useGLTF instantiates; blob:/data: images,
 * fetches and workers, because GLTFLoader fetches embedded GLB textures from
 * blob: URLs (found by a headless browser run); same-origin wss for presence.
 */
export function contentSecurityPolicy(publicOrigin = "") {
  const connect = ["'self'", "blob:", "data:"];
  if (publicOrigin) connect.push(publicOrigin.replace(/^http/, "ws"));
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' data: blob:",
    `connect-src ${connect.join(" ")}`,
    "worker-src 'self' blob:",
    // A merchant's own site opens inside its house, in a sandboxed frame (app/src/ui/HouseSiteWindow.tsx).
    "frame-src https:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Precompressed variants, in server preference order. */
const ENCODINGS = Object.freeze([Object.freeze({ name: "br", suffix: ".br" }), Object.freeze({ name: "gzip", suffix: ".gz" })]);

/** The encodings (br, gzip) the Accept-Encoding header allows, best first; q=0 refuses one, "*" allows the rest. */
export function preferredEncodings(header) {
  const offered = new Map();
  for (const part of String(header ?? "").split(",")) {
    const [token, ...params] = part.trim().toLowerCase().split(";").map((p) => p.trim());
    if (!token) continue;
    const q = params.find((p) => p.startsWith("q="));
    const quality = q === undefined ? 1 : Number(q.slice(2));
    offered.set(token, Number.isFinite(quality) ? quality : 0);
  }
  const wildcard = offered.get("*");
  return ENCODINGS.map((e) => e.name).filter((name) => (offered.get(name) ?? wildcard ?? 0) > 0);
}

export function securityHeaders(publicOrigin = "") {
  return Object.freeze({
    "content-security-policy": contentSecurityPolicy(publicOrigin),
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "cross-origin-opener-policy": "same-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
  });
}

/** Validates API_PROXY_TIMEOUT_MS (1..300000 ms), falling back when unset. */
export function parseProxyTimeoutMs(value, fallback = DEFAULT_API_PROXY_TIMEOUT_MS) {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  const ms = Number(value);
  if (!Number.isInteger(ms) || ms < 1 || ms > MAX_API_PROXY_TIMEOUT_MS) throw new Error(`invalid API_PROXY_TIMEOUT_MS ${value}`);
  return ms;
}

/** Parses opt-in trusted reverse proxy config (safe default: single loopback hop only). */
export function parseTrustProxy(env = {}) {
  const trustVercelForwardedFor = ON_VALUES.has(String(env?.TRUST_VERCEL_FORWARDED_FOR ?? "").trim().toLowerCase());
  const rawHops = env?.TRUSTED_PROXY_HOPS;
  let trustedProxyHops = 1;
  if (rawHops !== undefined && rawHops !== null && String(rawHops).trim() !== "") {
    trustedProxyHops = Number(rawHops);
    if (!Number.isInteger(trustedProxyHops) || trustedProxyHops < 1 || trustedProxyHops > MAX_TRUSTED_PROXY_HOPS) {
      throw new Error(`invalid TRUSTED_PROXY_HOPS ${rawHops}`);
    }
  }
  return Object.freeze({ trustVercelForwardedFor, trustedProxyHops });
}

/** The address the API should count this request under (see the module comment). */
export function forwardedFor(req, trust = DEFAULT_TRUST_PROXY) {
  const socketAddress = req.socket?.remoteAddress ?? "";
  if (!LOOPBACK.has(socketAddress)) return socketAddress;
  if (trust?.trustVercelForwardedFor) {
    const vercelHop = String(req.headers["x-vercel-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean).at(-1);
    if (vercelHop && net.isIP(vercelHop)) return vercelHop;
  }
  const hops = Number.isInteger(trust?.trustedProxyHops) && trust.trustedProxyHops >= 1 ? trust.trustedProxyHops : 1;
  const entries = String(req.headers["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (entries.length === 0) return socketAddress;
  const hop = entries.length >= hops ? entries[entries.length - hops] : entries.at(-1);
  return hop && net.isIP(hop) ? hop : socketAddress;
}

/** "/api/x?y" -> "/x?y"; "/api" -> "/"; "/api//x" -> "/x" (never a "//" authority-like path); null when not under /api. */
export function stripApiPrefix(url) {
  if (url !== API_PREFIX && !url.startsWith(`${API_PREFIX}/`) && !url.startsWith(`${API_PREFIX}?`)) return null;
  const rest = url.slice(API_PREFIX.length);
  return rest.startsWith("/") ? rest.replace(/^\/+/, "/") : `/${rest}`;
}

const isPresencePath = (url) => url === PRESENCE_PATH || url.startsWith(`${PRESENCE_PATH}?`);

/** Request headers for the API: hop-by-hop removed, one trusted X-Forwarded-For. */
function upstreamHeaders(req, trust = DEFAULT_TRUST_PROXY) {
  const headers = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (!HOP_BY_HOP.has(name) && !name.startsWith("x-forwarded-")) headers[name] = value;
  }
  headers["x-forwarded-for"] = forwardedFor(req, trust);
  headers["x-forwarded-proto"] = req.headers["x-forwarded-proto"] === "https" ? "https" : "http";
  return headers;
}

/** The file under `root` for a URL path, or null for traversal, NUL bytes or bad encoding. */
export function resolveStaticPath(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const full = resolve(root, `.${decoded.startsWith("/") ? decoded : `/${decoded}`}`);
  return full === root || full.startsWith(root + sep) ? full : null;
}

async function regularFile(root, path) {
  try {
    const real = await realpath(path);
    if (real !== root && !real.startsWith(root + sep)) return null;
    const info = await stat(real);
    return info.isFile() ? { path: real, size: info.size, mtimeMs: info.mtimeMs } : null;
  } catch {
    return null;
  }
}

function sendText(res, status, text, headers) {
  res.writeHead(status, { ...headers, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
  res.end(text);
}

/** A weak validator from size and mtime (plus the encoding): cheap, and it changes whenever a rebuild rewrites the file. */
const etagFor = (file, encoding = "") => `W/"${file.size.toString(16)}-${Math.floor(file.mtimeMs).toString(16)}${encoding ? `-${encoding}` : ""}"`;

const isCompressible = (path) => COMPRESSIBLE.has(extname(path).toLowerCase());

/** The best precompressed copy the client accepts, ignoring copies older than their source. */
async function encodedVariant(root, file, acceptEncoding) {
  if (!isCompressible(file.path)) return null;
  for (const name of preferredEncodings(acceptEncoding)) {
    const suffix = ENCODINGS.find((e) => e.name === name).suffix;
    const variant = await regularFile(root, file.path + suffix);
    if (variant && variant.mtimeMs >= file.mtimeMs) return Object.freeze({ name, file: variant });
  }
  return null;
}

/** Does the request's If-None-Match / If-Modified-Since still match this file? */
function notModified(req, etag, mtimeMs) {
  const tags = req.headers["if-none-match"];
  if (tags) return tags.split(",").map((t) => t.trim()).some((t) => t === etag || t === "*");
  const since = Date.parse(req.headers["if-modified-since"] ?? "");
  return Number.isFinite(since) && Math.floor(mtimeMs / 1000) * 1000 <= since;
}

function sendFile(req, res, file, headers, cacheControl, variant = null) {
  const type = CONTENT_TYPES[extname(file.path).toLowerCase()] ?? "application/octet-stream";
  const body = variant?.file ?? file;
  const etag = etagFor(body, variant?.name);
  const validators = { etag, "last-modified": new Date(file.mtimeMs).toUTCString(), "cache-control": cacheControl };
  const negotiated = {
    ...(isCompressible(file.path) ? { vary: "Accept-Encoding" } : {}),
    ...(variant ? { "content-encoding": variant.name, "x-decoded-content-length": String(file.size) } : {}),
  };
  if (notModified(req, etag, file.mtimeMs)) {
    res.writeHead(304, { ...headers, ...validators, ...negotiated });
    return res.end();
  }
  res.writeHead(200, { ...headers, ...validators, ...negotiated, "content-type": type, "content-length": body.size });
  if (req.method === "HEAD") return res.end();
  const stream = createReadStream(body.path);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

/** Vite's hashed build output lives under /assets/ and never changes under the same name. */
const cacheControlFor = (urlPath) => (urlPath.startsWith("/assets/") ? IMMUTABLE : REVALIDATE);

async function serveStatic(req, res, { root, headers }) {
  if (req.method !== "GET" && req.method !== "HEAD") return sendText(res, 405, "method not allowed", { ...headers, allow: "GET, HEAD" });
  const urlPath = req.url.split("?")[0];
  const full = resolveStaticPath(root, urlPath);
  if (!full) return sendText(res, 400, "bad path", headers);
  const file = await regularFile(root, full);
  if (file) return sendFile(req, res, file, headers, cacheControlFor(urlPath), await encodedVariant(root, file, req.headers["accept-encoding"]));
  // SPA fallback for routes; a missing asset (with an extension) stays a 404.
  if (extname(urlPath)) return sendText(res, 404, "not found", headers);
  const index = await regularFile(root, join(root, "index.html"));
  if (!index) return sendText(res, 503, "client not built", headers);
  return sendFile(req, res, index, headers, REVALIDATE);
}

/** The limit's answer to a request, on a connection that then closes (its body is not read). */
function refuseRequest(res, reason, headers) {
  const { status, text } = LIMIT_REFUSALS[reason];
  sendText(res, status, text, { ...headers, "retry-after": String(RETRY_AFTER_SECONDS), connection: "close" });
}

/** The same for an upgrade, where there is only the socket: a bare answer, then the socket is closed. */
function refuseUpgrade(socket, reason) {
  const { status, reason: phrase } = LIMIT_REFUSALS[reason];
  socket.on("error", () => {});
  socket.end(`HTTP/1.1 ${status} ${phrase}\r\nRetry-After: ${RETRY_AFTER_SECONDS}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, () => socket.destroy());
}

/**
 * The agent for the proxy's API requests: kept-alive sockets, never more of
 * them than the request limit.
 *
 * A place in the limit is held until the upstream request emits `close`
 * (proxyApi). With a keep-alive agent that means the request is done with
 * its socket, not that the socket is closed: an answered request hands the
 * socket back to the agent, where it stays open and idle until the API's
 * keep-alive timeout, still one of the API's connections. That does not
 * break the limit, because the agent gives a new request an idle socket
 * before it opens one, so sockets in use plus idle never pass the most that
 * were in use at once. `maxSockets` makes the agent itself hold that line:
 * should the count of places ever be wrong, a request waits for a socket
 * instead of opening one more on the API. It is the proxy's own agent, not
 * Node's shared one, so nothing else in the process draws on the bound.
 */
const createApiAgent = (limits) => new http.Agent({ keepAlive: true, maxSockets: limits.capacity("apiRequests") });

/** The upstream request for `req`, or null when it cannot even be opened (http.request throws on a path or header it will not send). */
function openUpstream(req, { api, agent, path, trustProxy = DEFAULT_TRUST_PROXY, requestImpl = http.request }, onAnswer) {
  try {
    return requestImpl({ host: api.hostname, port: api.port, method: req.method, path, headers: upstreamHeaders(req, trustProxy), agent }, onAnswer);
  } catch {
    return null;
  }
}

export function proxyApi(req, res, {
  api, agent, headers, path, limits,
  apiProxyTimeoutMs = DEFAULT_API_PROXY_TIMEOUT_MS,
  trustProxy = DEFAULT_TRUST_PROXY,
  requestImpl = http.request,
}) {
  const declared = Number(req.headers["content-length"] ?? 0);
  if (declared > MAX_BODY_BYTES) return sendText(res, 413, "request too large", headers);
  const place = limits.take("apiRequests", forwardedFor(req, trustProxy));
  if (!place.ok) return refuseRequest(res, place.reason, headers);
  const upstream = openUpstream(req, { api, agent, path, trustProxy, requestImpl }, (answer) => {
    const out = { ...answer.headers, ...headers };
    for (const name of HOP_BY_HOP) delete out[name];
    res.writeHead(answer.statusCode ?? 502, out);
    answer.pipe(res);
  });
  if (!upstream) {
    place.release();
    return sendText(res, 502, "api unavailable", headers);
  }
  let timedOut = false;
  const onTimeout = () => {
    if (timedOut) return;
    timedOut = true;
    req.unpipe?.(upstream);
    upstream.destroy();
    if (!res.headersSent) sendText(res, 504, "api timeout", headers);
    else res.destroy();
  };
  const deadline = setTimeout(onTimeout, apiProxyTimeoutMs);
  deadline.unref?.();
  const clearDeadline = () => clearTimeout(deadline);
  upstream.setTimeout?.(apiProxyTimeoutMs, onTimeout);
  // The place is the API connection: it goes back when the upstream request has closed, and only then.
  upstream.on("close", place.release);
  upstream.on("close", clearDeadline);
  upstream.on("error", () => {
    clearDeadline();
    if (timedOut) return;
    if (!res.headersSent) sendText(res, 502, "api unavailable", headers);
    else res.destroy();
  });
  // A client that goes away before the request is complete takes the upstream request with it.
  req.on("close", () => {
    if (!req.complete) upstream.destroy();
  });
  res.on("finish", clearDeadline);
  // When the answer is over, so is the upstream request, whatever state it is in. The client may have gone
  // before its answer was, or the API may have answered before the body had arrived (it does for a request
  // it refuses): the body would then keep the API connection open while the client, who has its answer,
  // asks again. An unfinished upstream request is ended here; the rest of the body is read and dropped.
  res.on("close", () => {
    clearDeadline();
    if (res.writableFinished && upstream.writableFinished) return;
    req.unpipe(upstream);
    upstream.destroy();
    req.resume();
  });
  let received = 0;
  req.on("data", (chunk) => {
    received += chunk.length;
    if (received <= MAX_BODY_BYTES) return;
    upstream.destroy();
    if (!res.headersSent) sendText(res, 413, "request too large", headers);
    req.destroy();
  });
  req.pipe(upstream);
}

/** Raw upgrade proxy for /presence: re-sends the request head to the API, then pipes both ways. */
function proxyUpgrade(req, socket, head, { api, limits, trustProxy = DEFAULT_TRUST_PROXY }) {
  if (!isPresencePath(req.url)) return socket.destroy();
  const place = limits.take("upgrades", forwardedFor(req, trustProxy));
  if (!place.ok) return refuseUpgrade(socket, place.reason);
  const headers = upstreamHeaders(req, trustProxy);
  headers.connection = "Upgrade";
  headers.upgrade = req.headers.upgrade ?? "websocket";
  const upstream = net.connect({ host: api.hostname, port: Number(api.port) }, () => {
    const lines = [`GET ${req.url} HTTP/1.1`];
    for (const [name, value] of Object.entries(headers)) {
      for (const v of Array.isArray(value) ? value : [value]) lines.push(`${name}: ${String(v).replace(/[\r\n]/g, "")}`);
    }
    upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  const close = () => {
    upstream.destroy();
    socket.destroy();
  };
  upstream.on("error", close);
  socket.on("error", close);
  socket.on("close", close);
  // The place is the API connection: it goes back when that socket has closed, which every path above leads to.
  upstream.on("close", () => {
    close();
    place.release();
  });
}

/** The demo web server (not listening). Options default from SERVE_* / API_URL / DIST_DIR / PUBLIC_ORIGIN; `limits` overrides PROXY_LIMITS (tests). */
export async function createServeServer({
  distDir = DEFAULT_DIST_DIR,
  apiUrl = DEFAULT_API_URL,
  publicOrigin = "",
  limits: limitOptions,
  apiProxyTimeoutMs = DEFAULT_API_PROXY_TIMEOUT_MS,
  trustProxy = DEFAULT_TRUST_PROXY,
} = {}) {
  const timeoutMs = parseProxyTimeoutMs(apiProxyTimeoutMs);
  const limits = createProxyLimits(limitOptions);
  const root = await realpath(resolve(distDir)).catch(() => resolve(distDir));
  const api = new URL(apiUrl);
  if (api.protocol !== "http:") throw new Error("API_URL must be an http:// loopback URL");
  const headers = securityHeaders(publicOrigin);
  const agent = createApiAgent(limits);
  const server = http.createServer((req, res) => {
    const path = stripApiPrefix(req.url ?? "/");
    if (path !== null) return proxyApi(req, res, { api, agent, headers, path, limits, apiProxyTimeoutMs: timeoutMs, trustProxy });
    serveStatic(req, res, { root, headers }).catch(() => {
      if (!res.headersSent) sendText(res, 500, "internal error", headers);
    });
  });
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  server.on("upgrade", (req, socket, head) => proxyUpgrade(req, socket, head, { api, limits, trustProxy }));
  server.on("clientError", (_error, socket) => socket.destroy());
  // Idle API sockets go with the server.
  server.on("close", () => agent.destroy());
  return server;
}

function envPort(value, fallback) {
  const port = Number(value ?? fallback);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`invalid port ${value}`);
  return port;
}

async function main(env = process.env) {
  const port = envPort(env.SERVE_PORT, DEFAULT_SERVE_PORT);
  const apiProxyTimeoutMs = parseProxyTimeoutMs(env.API_PROXY_TIMEOUT_MS);
  const trustProxy = parseTrustProxy(env);
  const server = await createServeServer({
    distDir: env.DIST_DIR || DEFAULT_DIST_DIR,
    apiUrl: env.API_URL || DEFAULT_API_URL,
    publicOrigin: env.PUBLIC_ORIGIN || "",
    apiProxyTimeoutMs,
    trustProxy,
  });
  server.listen(port, BIND_HOST, () => console.log(`nervix-world demo web on ${BIND_HOST}:${port} -> ${env.API_URL || DEFAULT_API_URL}`));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(`serve failed: ${error.message}`);
    process.exit(1);
  });
}
