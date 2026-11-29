/** SSRF guard building blocks (src/passport-address.mjs): public-address test and origin normalisation. */
import test from "node:test";
import assert from "node:assert/strict";

import { isPublicAddress, canonicalAddress, normalizeOrigin } from "../src/passport-address.mjs";
import { PassportError } from "../src/passport.mjs";

const REFUSED = [
  // IPv4: this network, private, CGNAT, loopback, link-local and cloud metadata, special, documentation, multicast, reserved, broadcast
  "0.0.0.0", "0.1.2.3", "10.0.0.1", "10.255.255.255", "100.64.0.1", "127.0.0.1", "127.1.2.3", "169.254.169.254", "169.254.0.1",
  "172.16.0.1", "172.31.255.255", "192.0.0.8", "192.0.2.1", "192.88.99.1", "192.168.1.1", "198.18.0.1", "198.51.100.7",
  "203.0.113.9", "224.0.0.1", "239.1.1.1", "240.0.0.1", "255.255.255.255",
  // IPv6: unspecified, loopback, IPv4-mapped (dotted and hex), IPv4-compatible, NAT64, discard, Teredo/ORCHID, documentation, 6to4, ULA (incl. AWS metadata), link-local, site-local, multicast
  "::", "::1", "0:0:0:0:0:0:0:1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1", "::ffff:169.254.169.254", "::ffff:a9fe:a9fe",
  "::127.0.0.1", "64:ff9b::7f00:1", "64:ff9b:1::1", "100::1", "2001::1", "2001:db8::1", "2002:7f00:1::1",
  "fc00::1", "fd00:ec2::254", "fe80::1", "fe80::1%en0", "fec0::1", "ff02::1",
  // not an address at all
  "", "localhost", "example.com", "1.2.3", "::ffff:1.2.3.4.5", null, undefined,
];
const ALLOWED = ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "2a00:1450:4001::200e", "::ffff:8.8.8.8"];

test("every private, loopback, link-local, metadata and special range is refused, IPv4, IPv6 and IPv4-mapped", () => {
  for (const address of REFUSED) assert.equal(isPublicAddress(address), false, String(address));
});

test("ordinary public addresses pass", () => {
  for (const address of ALLOWED) assert.equal(isPublicAddress(address), true, address);
});

test("canonical form folds IPv4-mapped IPv6 to IPv4 and compresses IPv6", () => {
  assert.equal(canonicalAddress("::ffff:127.0.0.1"), "127.0.0.1");
  assert.equal(canonicalAddress("::FFFF:7F00:0001"), "127.0.0.1");
  assert.equal(canonicalAddress("2606:4700:4700:0:0:0:0:1111"), "2606:4700:4700::1111");
  assert.equal(canonicalAddress("8.8.8.8"), "8.8.8.8");
  assert.equal(canonicalAddress("nope"), null);
});

const refusedOrigin = (raw) => assert.throws(() => normalizeOrigin(raw), (e) => e instanceof PassportError && e.code === "invalid_origin" && e.status === 400, String(raw));

test("an origin is normalised to https://<host>", () => {
  assert.equal(normalizeOrigin("https://Shop.Example.COM"), "https://shop.example.com");
  assert.equal(normalizeOrigin("https://shop.example.com/"), "https://shop.example.com");
  assert.equal(normalizeOrigin("https://shop.example.com."), "https://shop.example.com");
  assert.equal(normalizeOrigin(" https://xn--bcher-kva.example "), "https://xn--bcher-kva.example");
  assert.equal(normalizeOrigin("https://shop.example.com:443"), "https://shop.example.com");
});

test("an origin that is not plain https on a public DNS name is refused", () => {
  for (const raw of [
    "http://shop.example.com", "ftp://shop.example.com", "file:///etc/passwd", "data:text/html,hi", "javascript:alert(1)", "gopher://x.example.com",
    "shop.example.com", "//shop.example.com", "https://", "https://user:pw@shop.example.com", "https://shop.example.com:8443",
    "https://shop.example.com/path", "https://shop.example.com/?q=1", "https://shop.example.com/#x",
    "https://127.0.0.1", "https://[::1]", "https://169.254.169.254", "https://2130706433", "https://0x7f.1",
    "https://localhost", "https://intranet", "https://printer.local", "https://db.internal", "https://a.localhost", "https://nas.home.arpa", "https://box.lan",
    "https://x.invalid", "https://-bad.example.com", `https://${"a".repeat(64)}.example.com`, `https://${"a.".repeat(130)}com`,
    "", null, undefined, 42, { origin: "https://shop.example.com" },
  ]) refusedOrigin(raw);
});
