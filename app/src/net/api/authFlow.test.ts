import test from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "./http.ts";
import { authThrownMessage, parseAuthChallenge, parseAuthVerify } from "./authFlow.ts";

test("parseAuthChallenge detects HTTP-200 server errors and suggests switching mode when appropriate", () => {
  const noUser = parseAuthChallenge({ error: "no_such_user" }, "login");
  assert.equal(noUser.ok, false);
  assert.equal(noUser.code, "no_such_user");
  assert.equal(noUser.suggestedMode, "signup");
  assert.match(noUser.message, /Create account/i);

  for (const code of ["email_taken", "already_exists"]) {
    const taken = parseAuthChallenge({ error: code }, "signup");
    assert.equal(taken.ok, false);
    assert.equal(taken.code, code);
    assert.equal(taken.suggestedMode, "login");
    assert.match(taken.message, /Sign in/i);
  }

  const invalid = parseAuthChallenge({ error: "invalid_email" }, "signup");
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, "invalid_email");
  assert.match(invalid.message, /valid email/i);

  const offline = parseAuthChallenge({ error: "identity_requires_database" }, "login");
  assert.equal(offline.ok, false);
  assert.equal(offline.code, "identity_requires_database");
  assert.match(offline.message, /unavailable/i);
});

test("parseAuthChallenge distinguishes demo devCode, emailed production code, and missing code", () => {
  const demo = parseAuthChallenge({ userId: "usr_1", devCode: "482910", emailed: false }, "login");
  assert.deepEqual(demo, { ok: true, devCode: "482910", emailed: false });

  const prod = parseAuthChallenge({ userId: "usr_1", devCode: null, emailed: true }, "signup");
  assert.deepEqual(prod, { ok: true, devCode: null, emailed: true });

  // Neither devCode nor emailed must NEVER succeed or bypass verification.
  const empty = parseAuthChallenge({ userId: "usr_1", devCode: null, emailed: false }, "login");
  assert.equal(empty.ok, false);
  assert.equal(empty.code, "no_code_issued");

  const blank = parseAuthChallenge({}, "login");
  assert.equal(blank.ok, false);
  assert.equal(blank.code, "no_code_issued");
});

test("parseAuthVerify rejects HTTP-200 verify errors and unverified payloads", () => {
  const mismatch = parseAuthVerify({ error: "mismatch" });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, "mismatch");
  assert.equal(mismatch.resetCodeStep, false, "mismatch keeps the code input open for retry");
  assert.match(mismatch.message, /doesn't match/i);

  for (const code of ["expired", "already_used", "too_many_attempts", "no_code", "no_such_user"]) {
    const res = parseAuthVerify({ error: code });
    assert.equal(res.ok, false, code);
    assert.equal(res.code, code);
    assert.equal(res.resetCodeStep, true, `${code} resets to request a fresh code`);
  }

  const notVerified = parseAuthVerify({ userId: "usr_1", displayName: "Ada", role: "player", verified: false, demo: true });
  assert.equal(notVerified.ok, false);
  assert.equal(notVerified.code, "not_verified");

  const missingUser = parseAuthVerify({ verified: true });
  assert.equal(missingUser.ok, false);
  assert.equal(missingUser.code, "not_verified");
});

test("parseAuthVerify returns a verified session only when verified is true with a userId", () => {
  const ok = parseAuthVerify({ userId: "usr_pub_123", displayName: "Mara", role: "player", verified: true, demo: true });
  assert.deepEqual(ok, {
    ok: true,
    session: {
      userId: "usr_pub_123",
      displayName: "Mara",
      role: "player",
      demo: true,
      verified: true,
    },
  });
});

test("authThrownMessage translates known ApiError codes and falls back cleanly", () => {
  assert.match(
    authThrownMessage(new ApiError(403, "devcode_local_only", "raw"), "login"),
    /email provider/i,
  );
  assert.match(
    authThrownMessage(new ApiError(503, "client_unattributed", "raw"), "login"),
    /connection could not be verified/i,
  );
  assert.match(
    authThrownMessage(new ApiError(429, "too_many_requests", "too many"), "verify"),
    /Too many sign-in attempts/i,
  );
  assert.equal(authThrownMessage(new Error("Network down"), "login"), "Network down");
  assert.match(authThrownMessage(null, "verify"), /Verification failed/i);
});
