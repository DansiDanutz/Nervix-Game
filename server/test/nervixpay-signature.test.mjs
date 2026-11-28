/** M3 (T6): the shared webhook signature check, used by live verification and the demo signer alike. */
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { signatureHeader, verifySignature, TOLERANCE_SECONDS } from "../src/nervixpay-signature.mjs";

const SECRET = randomBytes(32).toString("hex");
const NOW = 1_800_000_000;
const BODY = Buffer.from(JSON.stringify({ event: "payment.paid", orderId: "o1" }));

test("a body signed with the secret verifies, as a Buffer or a string", () => {
  const header = signatureHeader(BODY, SECRET, NOW);
  assert.deepEqual(verifySignature(BODY, header, SECRET, { nowSeconds: NOW }), { ok: true, t: NOW });
  assert.equal(verifySignature(BODY.toString("utf8"), header, SECRET, { nowSeconds: NOW }).ok, true);
});

test("missing, malformed, stale, wrong-secret and tampered signatures are refused with a code", () => {
  const header = signatureHeader(BODY, SECRET, NOW);
  assert.equal(verifySignature(BODY, undefined, SECRET, { nowSeconds: NOW }).code, "missing_signature");
  for (const bad of ["nonsense", "t=abc,v1=00", `t=${NOW}`, `v1=${"0".repeat(64)}`, `t=${NOW},t=${NOW},v1=00`, `t=${NOW},v1=zz`]) {
    assert.equal(verifySignature(BODY, bad, SECRET, { nowSeconds: NOW }).code, "malformed_signature", bad);
  }
  assert.equal(verifySignature(BODY, header, SECRET, { nowSeconds: NOW + TOLERANCE_SECONDS + 1 }).code, "stale_signature");
  assert.equal(verifySignature(BODY, header, SECRET, { nowSeconds: NOW - TOLERANCE_SECONDS - 1 }).code, "stale_signature");
  assert.equal(verifySignature(BODY, signatureHeader(BODY, "other", NOW), SECRET, { nowSeconds: NOW }).code, "invalid_signature");
  assert.equal(verifySignature(Buffer.from(`${BODY} `), header, SECRET, { nowSeconds: NOW }).code, "invalid_signature");
});

test("a rotated secret can be phased in: any matching v1 passes", () => {
  const v1 = signatureHeader(BODY, SECRET, NOW).split("v1=")[1];
  assert.equal(verifySignature(BODY, `t=${NOW},v1=${"ab".repeat(32)},v1=${v1}`, SECRET, { nowSeconds: NOW }).ok, true);
});
