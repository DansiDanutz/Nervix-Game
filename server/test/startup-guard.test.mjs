/**
 * M1 (T4): without an email provider, sign-in codes come back as `devCode`, so
 * an internet-facing server would hand any account to whoever asks. The API
 * refuses to start unless it is the public demo, a test run, listening on
 * loopback only, or has an email provider.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import { listenHost, startupRefusal, assertSafeStartup, trustedHosts, demoPaymentsAllowed } from "../src/startup-guard.mjs";
import { SERVER_ENTRY, testEnv } from "./helpers/server.mjs";

const PROD = Object.freeze({ NODE_ENV: "production" });

test("the listener defaults to loopback; HOST picks another interface", () => {
  assert.equal(listenHost({}), "127.0.0.1");
  assert.equal(listenHost({ HOST: " 0.0.0.0 " }), "0.0.0.0");
});

test("a non-demo, non-test, non-loopback server without an email provider is refused", () => {
  for (const host of ["0.0.0.0", "::", "192.168.1.20", "world.example"]) {
    const reason = startupRefusal({ ...PROD, HOST: host });
    assert.match(reason, /devCode/, host);
    assert.throws(() => assertSafeStartup({ ...PROD, HOST: host }), /refused to start/, host);
  }
});

/** Live NervixPay, as payments-config.mjs allows it. */
const LIVE_PAYMENTS = Object.freeze({ NERVIXPAY_MODE: "live", NERVIX_WORLD_SLICE: "0", NERVIXPAY_AGENT_TOKEN: "tok", NERVIXPAY_BASE_URL: "https://pay.example" });

test("loopback, the public demo, or email plus live payments may start", () => {
  for (const host of [undefined, "127.0.0.1", "localhost", "::1", "[::1]"]) {
    assert.equal(startupRefusal({ ...PROD, HOST: host }), null, String(host));
    assert.equal(startupRefusal({ NODE_ENV: "test", HOST: host }), null, `test on ${host}`);
  }
  assert.equal(startupRefusal({ ...PROD, ...LIVE_PAYMENTS, HOST: "0.0.0.0", RESEND_API_KEY: "re_x" }), null);
  assert.equal(startupRefusal({ ...PROD, HOST: "0.0.0.0", NERVIX_WORLD_PUBLIC_DEMO: "1" }), null, "the public demo has its own boot guard and binds loopback");
});

test("C1: a non-loopback server with email but no live payments is refused (buyers could settle their own orders)", () => {
  const reason = startupRefusal({ ...PROD, HOST: "0.0.0.0", RESEND_API_KEY: "re_x" });
  assert.match(reason, /payments/);
  assert.ok(!reason.includes("re_x"), "never echoes a secret");
});

test("H2: NODE_ENV=test is exempt only on loopback", () => {
  assert.match(startupRefusal({ NODE_ENV: "test", HOST: "0.0.0.0" }), /devCode/);
  assert.match(startupRefusal({ NODE_ENV: "test", HOST: "0.0.0.0", RESEND_API_KEY: "re_x" }), /payments/);
});

test("C1: demo payments are handed out only by test runs, loopback devCode runs or the public demo", () => {
  assert.equal(demoPaymentsAllowed({ NODE_ENV: "test" }), true);
  assert.equal(demoPaymentsAllowed({ ...PROD }), true, "loopback, no email provider");
  assert.equal(demoPaymentsAllowed({ ...PROD, NERVIX_WORLD_PUBLIC_DEMO: "1" }), true, "the public demo policy disables these routes itself");
  assert.equal(demoPaymentsAllowed({ ...PROD, RESEND_API_KEY: "re_x" }), false, "an email provider means real users");
  assert.equal(demoPaymentsAllowed({ ...PROD, HOST: "0.0.0.0" }), false);
  assert.equal(demoPaymentsAllowed({ NODE_ENV: "test", HOST: "0.0.0.0" }), false);
  assert.equal(demoPaymentsAllowed({ ...PROD, ...LIVE_PAYMENTS }), false, "live payments settle through the provider only");
});

test("the real entry point exits non-zero before listening on an unsafe config", () => {
  const out = spawnSync(process.execPath, [SERVER_ENTRY], {
    env: testEnv({ NODE_ENV: "production", HOST: "0.0.0.0", PORT: "1" }),
    encoding: "utf8",
    timeout: 15_000,
  });
  assert.equal(out.status, 1);
  assert.match(out.stderr, /refused to start/);
});

test("devCode runs trust only loopback and the allow-listed origins' hosts (DNS rebinding)", () => {
  const hosts = trustedHosts({ ...PROD }, ["https://world.example", "http://Play.Example:8080"]);
  for (const host of ["localhost", "127.0.0.1", "[::1]", "world.example", "play.example"]) assert.ok(hosts.includes(host), host);
  assert.ok(!hosts.includes("rebind.attacker.test"));
  assert.deepEqual(trustedHosts({ NODE_ENV: "test" }, []).slice().sort(), ["127.0.0.1", "::1", "[::1]", "localhost"].sort(), "test runs hand out devCode too");
});

test("an email provider or the public demo needs no Host allow-list", () => {
  assert.equal(trustedHosts({ ...PROD, RESEND_API_KEY: "re_x" }, []), null);
  assert.equal(trustedHosts({ ...PROD, NERVIX_WORLD_PUBLIC_DEMO: "1" }, []), null);
});
