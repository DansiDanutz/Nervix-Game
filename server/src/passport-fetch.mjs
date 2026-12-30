/**
 * Website proof for the Business Passport (plan section 7A, threat T21).
 *
 * Two ways to prove control of https://<host>, both with the passport's random
 * token: a DNS TXT record `nervix-verify=<token>` at `_nervix.<host>`, or
 * `<meta name="nervix-verify" content="<token>">` on the homepage.
 *
 * The homepage fetch is the SSRF surface, so it is guarded here, not in the
 * transport:
 *   - the origin must already be a normalised https://<dns-name> (no IP
 *     literal, port, credentials or local name: passport-address.mjs);
 *   - every hop resolves the name once and refuses unless every address is
 *     public; the connection is pinned to that checked address (the transport
 *     never resolves), and the socket's remote address is checked again after
 *     connect, so a rebinding resolver cannot swap in a private address;
 *   - redirects are followed only within the same origin (scheme, host and
 *     port), at most FETCH_LIMITS.maxRedirects, each hop re-resolved and
 *     re-checked; any other scheme or host (file:, data:, http:) is refused;
 *   - one hard deadline covers DNS, connect, headers and body, every redirect
 *     included; the body is read up to the cap and the rest is dropped;
 *   - no cookies, no credentials, identity encoding (no decompression bombs).
 *
 * The lookup, TXT resolver and transport are injectable, so tests never touch
 * real DNS or the internet. Results are { ok, method, detail } and never throw.
 */

import { promises as dns } from "node:dns";
import https from "node:https";
import { canonicalAddress, isPublicAddress, normalizeOrigin } from "./passport-address.mjs";
import { FETCH_LIMITS } from "./passport-config.mjs";

const USER_AGENT = "NervixWorld-PassportCheck/1";
const HTTPS_PORT = 443;
const MAX_HEADER_BYTES = 16 * 1024;
const OK = 200;
const REDIRECTS = Object.freeze([301, 302, 303, 307, 308]);
const TXT_PREFIX = "nervix-verify=";
const META_TAG = /<meta\b[^>]*>/gi;
// Comments and raw-text elements, in document order (an unclosed one runs to the end): text inside is never a tag.
const NOT_MARKUP = /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title|template|noscript|xmp|iframe|noembed|noframes|plaintext)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
const HEAD_END = /<\/head\b|<body\b/i;
const ATTRIBUTE = /([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
const DNS_MISSING = Object.freeze(["ENODATA", "ENOTFOUND", "ESERVFAIL", "EREFUSED", "ENONAME", "NXDOMAIN"]);

class ProbeError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "ProbeError";
    this.reason = reason;
  }
}

const fail = (method, reason, extra = {}) => Object.freeze({ ok: false, method, detail: Object.freeze({ reason, ...extra }) });

/** Rejects with ProbeError(timeout) as soon as `signal` aborts, whatever `promise` does. */
function untilAborted(promise, signal) {
  if (signal.aborted) return Promise.reject(new ProbeError("timeout"));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new ProbeError("timeout"));
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/** A signal that aborts after `ms`, and its cleanup. */
function deadline(ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

/** One checked address for `host`: every answer must be public (a mixed answer is refused). */
async function resolvePublic(host, lookup, signal) {
  let answers;
  try {
    answers = await untilAborted(lookup(host), signal);
  } catch (error) {
    throw error instanceof ProbeError ? error : new ProbeError("dns_failed");
  }
  if (!Array.isArray(answers) || answers.length === 0) throw new ProbeError("dns_failed");
  if (!answers.every((a) => isPublicAddress(a?.address))) throw new ProbeError("private_address");
  const first = answers[0];
  return { address: canonicalAddress(first.address), family: first.family === 6 ? 6 : 4 };
}

function closeBody(body) {
  try {
    if (typeof body?.destroy === "function") body.destroy();
    else body?.[Symbol.asyncIterator]?.().return?.();
  } catch {
    /* already closed */
  }
}

/** Up to `cap` bytes of `body`; the rest is never read. */
async function readCapped(body, cap, signal) {
  const iterator = body[Symbol.asyncIterator]();
  const parts = [];
  let total = 0;
  try {
    while (total < cap) {
      const { value, done } = await untilAborted(iterator.next(), signal);
      if (done) return { text: Buffer.concat(parts).toString("utf8"), truncated: false };
      const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
      parts.push(chunk.subarray(0, cap - total));
      total += Math.min(chunk.length, cap - total);
    }
    return { text: Buffer.concat(parts).toString("utf8"), truncated: true };
  } finally {
    iterator.return?.().catch?.(() => {});
    closeBody(body);
  }
}

/** One hop: resolve and check, connect to the checked address, check the socket again. */
async function fetchHop(url, { lookup, transport, signal }) {
  const target = await resolvePublic(url.hostname, lookup, signal);
  let res;
  try {
    res = await untilAborted(transport({ url, address: target.address, family: target.family, signal }), signal);
  } catch (error) {
    throw error instanceof ProbeError ? error : new ProbeError("fetch_failed");
  }
  if (canonicalAddress(res.remoteAddress) !== target.address || !isPublicAddress(res.remoteAddress)) {
    closeBody(res.body);
    throw new ProbeError("connect_mismatch");
  }
  return res;
}

function nextHop(res, url, origin) {
  closeBody(res.body);
  const location = res.headers?.location;
  if (typeof location !== "string" || location === "") throw new ProbeError("bad_redirect");
  let next;
  try {
    next = new URL(location, url);
  } catch {
    throw new ProbeError("bad_redirect");
  }
  if (next.origin !== origin) throw new ProbeError("redirect_cross_origin");
  return next;
}

/** The final response for `start`: every hop checked by fetchHop, redirects followed on its own origin only. */
async function fetchChecked(start, deps, limits, signal) {
  let url = start;
  for (let hop = 0; hop <= limits.maxRedirects; hop += 1) {
    const res = await fetchHop(url, { ...deps, signal });
    if (!REDIRECTS.includes(res.status)) return res;
    url = nextHop(res, url, start.origin);
  }
  throw new ProbeError("too_many_redirects");
}

async function fetchHomepage(origin, deps, limits, signal) {
  const res = await fetchChecked(new URL("/", origin), deps, limits, signal);
  if (res.status !== OK) {
    closeBody(res.body);
    throw new ProbeError("http_status");
  }
  return readCapped(res.body, limits.bodyCapBytes, signal);
}

/** The response headers of a public https page through the same SSRF guard, or null. The body is never read. */
export async function fetchPageHeaders(pageUrl, { lookup, transport, limits = FETCH_LIMITS }) {
  let url;
  try {
    url = new URL(pageUrl);
  } catch {
    return null;
  }
  if (!originOk(url.origin)) return null;
  const { signal, done } = deadline(limits.fetchTimeoutMs);
  try {
    const res = await fetchChecked(url, { lookup, transport }, limits, signal);
    closeBody(res.body);
    return res.status === OK ? res.headers ?? {} : null;
  } catch {
    return null; // unreachable, private, or redirected to another site: the caller treats it as unknown
  } finally {
    done();
  }
}

/** The document's head as real markup: comments and raw-text content removed, cut at </head> or <body>. */
function headMarkup(html) {
  const markup = html.replace(NOT_MARKUP, "");
  const end = markup.search(HEAD_END);
  return end === -1 ? markup : markup.slice(0, end);
}

/**
 * True when the document's head carries <meta name="nervix-verify"
 * content="<token>"> as a real element: text in a comment, a script or style,
 * a title, a textarea or the body (where a site may echo visitors' input) never counts.
 */
export function hasMetaToken(html, token) {
  if (!token || typeof html !== "string") return false;
  for (const [tag] of headMarkup(html).matchAll(META_TAG)) {
    const attrs = {};
    for (const m of tag.matchAll(ATTRIBUTE)) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
    if (attrs.name?.trim().toLowerCase() === "nervix-verify" && attrs.content?.trim() === token) return true;
  }
  return false;
}

/** True when a TXT answer (records of string chunks) holds exactly nervix-verify=<token>. */
export function txtHasToken(records, token) {
  if (!token || !Array.isArray(records)) return false;
  return records.some((chunks) => (Array.isArray(chunks) ? chunks.join("") : String(chunks)).trim() === `${TXT_PREFIX}${token}`);
}

const originOk = (origin) => {
  try {
    return normalizeOrigin(origin) === origin;
  } catch {
    return false;
  }
};

/** Homepage meta-tag proof through the SSRF guard. */
export async function probeHomepage({ origin, token }, { lookup, transport, limits = FETCH_LIMITS }) {
  if (!originOk(origin)) return fail("meta_tag", "invalid_origin");
  const { signal, done } = deadline(limits.fetchTimeoutMs);
  try {
    const { text, truncated } = await fetchHomepage(origin, { lookup, transport }, limits, signal);
    if (hasMetaToken(text, token)) return Object.freeze({ ok: true, method: "meta_tag", detail: Object.freeze({ truncated }) });
    return fail("meta_tag", "token_mismatch", { truncated });
  } catch (error) {
    return fail("meta_tag", error instanceof ProbeError ? error.reason : (signal.aborted ? "timeout" : "fetch_failed"));
  } finally {
    done();
  }
}

/** DNS TXT proof at _nervix.<host>. DNS queries go to the system resolver, not to the merchant's host. */
export async function probeDnsTxt({ origin, token }, { resolveTxt, limits = FETCH_LIMITS }) {
  if (!originOk(origin)) return fail("dns_txt", "invalid_origin");
  const { signal, done } = deadline(limits.dnsTimeoutMs);
  try {
    const records = await untilAborted(resolveTxt(`_nervix.${new URL(origin).hostname}`), signal);
    if (txtHasToken(records, token)) return Object.freeze({ ok: true, method: "dns_txt", detail: Object.freeze({}) });
    return fail("dns_txt", "token_mismatch");
  } catch (error) {
    if (error instanceof ProbeError) return fail("dns_txt", error.reason);
    return fail("dns_txt", DNS_MISSING.includes(error?.code) ? "dns_txt_not_found" : "dns_failed");
  } finally {
    done();
  }
}

/** DNS TXT first; the homepage is fetched only when DNS does not verify. */
export async function verifyWebsite(input, deps) {
  const dnsTxt = await probeDnsTxt(input, deps);
  if (dnsTxt.ok) return dnsTxt;
  const metaTag = await probeHomepage(input, deps);
  if (metaTag.ok) return metaTag;
  return Object.freeze({ ok: false, method: null, detail: Object.freeze({ reason: "not_verified", dnsTxt: dnsTxt.detail.reason, metaTag: metaTag.detail.reason }) });
}

/**
 * One GET over TLS to an already checked address. `lookup` answers with that
 * address only, so the name is never resolved again here; SNI and the
 * certificate check use the site's name. `port` and `ca` exist for tests.
 */
export function httpsTransport({ url, address, family, signal, port = HTTPS_PORT, ca }) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: url.hostname,
      port,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      servername: url.hostname,
      agent: false,
      signal,
      ca,
      maxHeaderSize: MAX_HEADER_BYTES,
      lookup: (_host, options, callback) => (options?.all ? callback(null, [{ address, family }]) : callback(null, address, family)),
      headers: { host: url.hostname, "user-agent": USER_AGENT, accept: "text/html", "accept-encoding": "identity" },
    });
    req.once("response", (res) => resolve({ status: res.statusCode, headers: res.headers, body: res, remoteAddress: res.socket?.remoteAddress ?? null }));
    req.once("error", reject);
    req.end();
  });
}

/** The real network dependencies (system resolver, https). Tests pass their own. */
export function defaultWebsiteDeps(limits = FETCH_LIMITS) {
  const resolver = new dns.Resolver({ timeout: limits.dnsTimeoutMs, tries: 2 });
  return Object.freeze({
    lookup: (host) => dns.lookup(host, { all: true, verbatim: true }),
    resolveTxt: (name) => resolver.resolveTxt(name),
    transport: httpsTransport,
    limits,
  });
}
