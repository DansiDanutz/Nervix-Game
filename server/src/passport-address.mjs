/**
 * SSRF guard building blocks for the passport website check (plan section
 * 7A, threat T21). Pure: no DNS, no sockets.
 *
 * - isPublicAddress: true only for a globally routable unicast address.
 *   IPv4-mapped IPv6 (::ffff:a.b.c.d, also in hex) is judged as the IPv4 it
 *   carries; IPv6 must be in 2000::/3 (global unicast) and outside the special
 *   blocks inside it (Teredo, ORCHID, documentation, 6to4). NAT64, ULA (incl.
 *   the AWS metadata fd00:ec2::254), link-local, site-local, multicast,
 *   loopback and unspecified all fall outside 2000::/3.
 * - normalizeOrigin: a merchant-supplied origin becomes https://<dns-name>,
 *   or is refused. No IP literals, ports, credentials, paths or local names.
 */

import { BlockList, isIP } from "node:net";
import { PassportError } from "./passport.mjs";

const BLOCKED_V4 = Object.freeze([
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]);
// Special blocks inside 2000::/3. Everything outside 2000::/3 is refused by GLOBAL_V6.
const BLOCKED_V6 = Object.freeze([["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]);

const blockedV4 = new BlockList();
for (const [net, prefix] of BLOCKED_V4) blockedV4.addSubnet(net, prefix, "ipv4");
const blockedV6 = new BlockList();
for (const [net, prefix] of BLOCKED_V6) blockedV6.addSubnet(net, prefix, "ipv6");
const GLOBAL_V6 = new BlockList();
GLOBAL_V6.addSubnet("2000::", 3, "ipv6");

const MAPPED_HEX = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/;
const HEX_RADIX = 16;
const BYTE = 8;
const BYTE_MASK = 0xff;

function mappedToV4(hi, lo) {
  const a = parseInt(hi, HEX_RADIX);
  const b = parseInt(lo, HEX_RADIX);
  return [a >> BYTE, a & BYTE_MASK, b >> BYTE, b & BYTE_MASK].join(".");
}

/** The address in one canonical spelling (IPv4 dotted quad, or compressed lower-case IPv6), or null. */
export function canonicalAddress(raw) {
  if (typeof raw !== "string") return null;
  const address = raw.trim().split("%")[0];
  const family = isIP(address);
  if (family === 4) return address;
  if (family !== 6) return null;
  let compressed;
  try {
    compressed = new URL(`http://[${address}]`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const mapped = MAPPED_HEX.exec(compressed);
  return mapped ? mappedToV4(mapped[1], mapped[2]) : compressed;
}

/** True only for a public, globally routable unicast address. */
export function isPublicAddress(raw) {
  const address = canonicalAddress(raw);
  if (!address) return false;
  if (isIP(address) === 4) return !blockedV4.check(address, "ipv4");
  return GLOBAL_V6.check(address, "ipv6") && !blockedV6.check(address, "ipv6");
}

const ORIGIN_MAX = 300;
const HOST_MAX = 253;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const NUMERIC_LABEL = /^(0x[0-9a-f]*|\d+)$/;
const LOCAL_SUFFIXES = Object.freeze(["localhost", "local", "internal", "lan", "home.arpa", "invalid", "test", "onion"]);
const HTTPS_PREFIX = /^https:\/\//i;

const refuse = (message) => {
  throw new PassportError("invalid_origin", 400, message);
};

function cleanHost(rawHost) {
  const host = rawHost.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") || isIP(host)) refuse("origin must be a domain name, not an IP address");
  if (host.length > HOST_MAX) refuse("origin host is too long");
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) refuse("origin host must be a public domain name");
  if (NUMERIC_LABEL.test(labels.at(-1))) refuse("origin must be a domain name, not an IP address");
  if (LOCAL_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))) refuse("origin host must be a public domain name");
  return host;
}

/** https://<host> for a merchant-supplied origin; throws PassportError invalid_origin otherwise. */
export function normalizeOrigin(raw) {
  if (typeof raw !== "string") refuse("origin must be a string such as https://example.com");
  const text = raw.trim();
  if (text.length > ORIGIN_MAX || !HTTPS_PREFIX.test(text)) refuse("origin must start with https://");
  let url;
  try {
    url = new URL(text);
  } catch {
    return refuse("origin is not a valid URL");
  }
  if (url.protocol !== "https:") refuse("origin must use https");
  if (url.username || url.password) refuse("origin must not carry credentials");
  if (url.port) refuse("origin must use the default https port");
  if (url.pathname !== "/" || url.search || url.hash) refuse("origin must not have a path, query or fragment");
  return `https://${cleanHost(url.hostname)}`;
}
