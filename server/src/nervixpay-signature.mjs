/**
 * The NervixPay webhook signature (docs/webhooks.md in the NervixPay repo):
 *
 *   X-NervixPay-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>
 *
 * Verified against the raw body bytes before any JSON is parsed, in constant
 * time, with a 300 s replay window. Several v1 values are accepted (secret
 * rotation). Shared by the live adapter, the webhook dispatcher and the local
 * demo signer, so a demo payment goes through exactly the same check.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export const SIGNATURE_HEADER = "x-nervixpay-signature";
export const TOLERANCE_SECONDS = 300;
const HEX = /^[0-9a-f]+$/i;
const DIGITS = /^\d{1,12}$/;

const hmac = (secret, t, rawBody) => createHmac("sha256", secret).update(`${t}.`).update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8")).digest("hex");

/** The header value for `rawBody` signed at `t` (unix seconds). */
export function signatureHeader(rawBody, secret, t) {
  return `t=${t},v1=${hmac(secret, t, rawBody)}`;
}

function parseHeader(header) {
  const parts = String(header).split(",").map((kv) => kv.trim()).filter(Boolean);
  const ts = parts.filter((p) => p.startsWith("t=")).map((p) => p.slice(2));
  const v1 = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3)).filter((v) => HEX.test(v));
  if (ts.length !== 1 || !DIGITS.test(ts[0]) || v1.length === 0) return null;
  return { t: Number(ts[0]), v1 };
}

/**
 * { ok: true, t } or { ok: false, code } with code one of missing_signature,
 * malformed_signature, stale_signature, invalid_signature. Never throws.
 */
export function verifySignature(rawBody, header, secret, { nowSeconds = Date.now() / 1000, toleranceSeconds = TOLERANCE_SECONDS } = {}) {
  if (header === undefined || header === null || header === "") return { ok: false, code: "missing_signature" };
  const parsed = parseHeader(header);
  if (!parsed) return { ok: false, code: "malformed_signature" };
  if (Math.abs(nowSeconds - parsed.t) > toleranceSeconds) return { ok: false, code: "stale_signature" };
  const expected = Buffer.from(hmac(secret, parsed.t, rawBody), "hex");
  const match = parsed.v1.some((v) => {
    const given = Buffer.from(v, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  return match ? { ok: true, t: parsed.t } : { ok: false, code: "invalid_signature" };
}
