/**
 * Every outbound HTTP call has a deadline: with an injected fetch that never
 * answers, each call site gives up after its timeoutMs and rejects with a typed
 * error that names no URL, credential or upstream body. A call that answers
 * still carries an AbortSignal and returns as before. No real network.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { remoteProvider, createProvider, createSpeechProvider } from "../src/provider.mjs";
import { createEmailer } from "../src/email.mjs";
import { createLiveAdapter, NervixPayError } from "../src/nervixpay.live.mjs";
import { UpstreamTimeoutError } from "../src/upstream-deadline.mjs";
import { fetchMarketPart, MARKET_SOURCES } from "../src/market-feed.mjs";

const TINY_TIMEOUT_MS = 20;
/** Far above TINY_TIMEOUT_MS: a call still pending by then never had a deadline. */
const HANG_GUARD_MS = 2_000;
const SECRET = "sk-never-in-errors";
const MODEL_URL = "https://model.example.test/v1";
const SPEECH_URL = "https://speech.example.test/v1";
const PAY_URL = "https://pay.example.test";
const ORDER = Object.freeze({ id: "ord_1", totalMinor: 1250, currency: "EUR", merchantId: "mer_1" });
const CHAT_INPUT = Object.freeze({ system: "s", context: { knowledge: [] }, message: "m" });
const EMAIL = Object.freeze({ to: "player@example.test", subject: "Code", text: "123456" });

/** Rejects with the signal's reason once it aborts, like fetch; never resolves on its own. */
const untilAborted = (signal) => new Promise((_resolve, reject) => {
  signal.addEventListener("abort", () => reject(signal.reason), { once: true });
});

/** A fetch that never answers. */
const hungFetch = (_url, init) => untilAborted(init.signal);

/** A fetch whose headers arrive but whose body never does. */
const stalledBodyFetch = async (_url, init) => ({
  ok: true,
  status: 200,
  json: () => untilAborted(init.signal),
  text: () => untilAborted(init.signal),
  arrayBuffer: () => untilAborted(init.signal),
});

/** A fetch that answers `payload` and records the init it was called with. */
function answeringFetch(payload) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      json: async () => payload,
      text: async () => JSON.stringify(payload),
      arrayBuffer: async () => new TextEncoder().encode("mp3").buffer,
    };
  };
  return { fetch, calls };
}

/** Settles `promise`, failing instead of hanging the suite when no deadline fires. */
async function settled(promise) {
  let guard;
  const hang = new Promise((_resolve, reject) => {
    guard = setTimeout(() => reject(new Error("call hung: no deadline")), HANG_GUARD_MS);
  });
  try {
    return await Promise.race([promise, hang]);
  } finally {
    clearTimeout(guard);
  }
}

function assertNonSecret(error) {
  const text = `${error.message} ${error.stack ?? ""}`;
  for (const leak of [SECRET, "example.test", "Bearer"]) assert.ok(!text.includes(leak), `error leaks ${leak}: ${error.message}`);
}

async function assertTimesOut(promise, { name, code }) {
  const started = Date.now();
  const error = await settled(promise).then(
    () => assert.fail("expected a timeout rejection"),
    (e) => e,
  );
  assert.equal(error.name, name, error.stack);
  assert.equal(error.code, code);
  assert.ok(Date.now() - started < HANG_GUARD_MS);
  assertNonSecret(error);
  return error;
}

const UPSTREAM_TIMEOUT = Object.freeze({ name: "UpstreamTimeoutError", code: "timeout" });
const NERVIXPAY_TIMEOUT = Object.freeze({ name: "NervixPayError", code: "timeout" });

const chat = (fetch) => remoteProvider({ baseUrl: MODEL_URL, apiKey: SECRET, fetch, timeoutMs: TINY_TIMEOUT_MS });
const speech = (fetch) => createSpeechProvider({ SPEECH_BASE_URL: SPEECH_URL, SPEECH_KEY: SECRET }, { fetch, timeoutMs: TINY_TIMEOUT_MS });
const emailer = (fetch) => createEmailer({ RESEND_API_KEY: SECRET }, { fetch, timeoutMs: TINY_TIMEOUT_MS });
const payments = (fetch) => createLiveAdapter({ baseUrl: PAY_URL, agentToken: SECRET, fetch, timeoutMs: TINY_TIMEOUT_MS });
const market = (part) => (fetch) => fetchMarketPart(part, { fetchImpl: fetch, timeoutMs: TINY_TIMEOUT_MS });

/** [label, call made with an injected fetch, expected timeout error, whether a success reads the body]. */
const SITES = Object.freeze([
  ["chat completion", (fetch) => chat(fetch).complete(CHAT_INPUT), UPSTREAM_TIMEOUT, true],
  ["speech", (fetch) => speech(fetch).speak("hello"), UPSTREAM_TIMEOUT, true],
  ["email", (fetch) => emailer(fetch).send(EMAIL), UPSTREAM_TIMEOUT, false],
  ["nervixpay checkout", (fetch) => payments(fetch).createCheckout(ORDER), NERVIXPAY_TIMEOUT, true],
  ["nervixpay payment lookup", (fetch) => payments(fetch).getPayment("pay_1"), NERVIXPAY_TIMEOUT, true],
  ...Object.keys(MARKET_SOURCES).map((part) => [`market ${part}`, market(part), UPSTREAM_TIMEOUT, true]),
]);

for (const [label, run, expected, readsBody] of SITES) {
  test(`${label}: a fetch that never answers rejects with a typed timeout after timeoutMs`, async () => {
    await assertTimesOut(run(hungFetch), expected);
  });

  if (readsBody) {
    test(`${label}: a body that never arrives is inside the same deadline`, async () => {
      await assertTimesOut(run(stalledBodyFetch), expected);
    });
  }
}

test("email: a send succeeds on the status alone, so a body that never arrives cannot hang it", async () => {
  assert.equal(await settled(emailer(stalledBodyFetch).send(EMAIL)), true);
});

test("the timeout errors are the existing typed errors", async () => {
  const pay = await settled(payments(hungFetch).getPayment("pay_1")).catch((e) => e);
  assert.ok(pay instanceof NervixPayError);
  const model = await settled(chat(hungFetch).complete(CHAT_INPUT)).catch((e) => e);
  assert.ok(model instanceof UpstreamTimeoutError);
});

test("chat completion: an answering fetch gets a signal and the reply is returned", async () => {
  const { fetch, calls } = answeringFetch({ choices: [{ message: { content: "hi there" } }] });
  assert.equal(await chat(fetch).complete(CHAT_INPUT), "hi there");
  assert.equal(calls.length, 1);
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(calls[0].url, `${MODEL_URL}/chat/completions`);
});

test("createProvider passes the injected fetch and deadline to the remote provider", async () => {
  const env = { AGENT_MODEL_BASE_URL: MODEL_URL, AGENT_MODEL_KEY: SECRET };
  const provider = createProvider(env, { fetch: hungFetch, timeoutMs: TINY_TIMEOUT_MS });
  assert.equal(provider.name, "remote");
  await assertTimesOut(provider.complete(CHAT_INPUT), UPSTREAM_TIMEOUT);
});

test("speech: an answering fetch gets a signal and the audio is returned", async () => {
  const { fetch, calls } = answeringFetch({});
  const audio = await speech(fetch).speak("hello");
  assert.match(audio, /^data:audio\/mpeg;base64,/);
  assert.ok(calls[0].init.signal instanceof AbortSignal);
});

test("email: an answering fetch gets a signal and the send reports success", async () => {
  const { fetch, calls } = answeringFetch({ id: "em_1" });
  assert.equal(await emailer(fetch).send(EMAIL), true);
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
});

test("nervixpay: answering calls get a signal and return the upstream result", async () => {
  const link = answeringFetch({ paymentLink: { id: "pl_1" } });
  const checkout = await payments(link.fetch).createCheckout(ORDER);
  assert.equal(checkout.checkoutId, "pl_1");
  assert.ok(link.calls[0].init.signal instanceof AbortSignal);

  const lookup = answeringFetch({ id: "pay_1", status: "paid" });
  assert.deepEqual(await payments(lookup.fetch).getPayment("pay_1"), { id: "pay_1", status: "paid" });
  assert.ok(lookup.calls[0].init.signal instanceof AbortSignal);
});

test("market: an answering fetch gets a signal, no redirects and only the source's fixed URL", async () => {
  const { fetch, calls } = answeringFetch({ data: [{ value: "8", value_classification: "Extreme Fear" }] });
  assert.deepEqual(await market("fearGreed")(fetch), { value: 8, label: "Extreme Fear" });
  assert.equal(calls[0].url, MARKET_SOURCES.fearGreed.url);
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(calls[0].init.redirect, "error");
});

test("a non-timeout upstream failure keeps its existing error", async () => {
  const failing = async () => ({ ok: false, status: 503, text: async () => "busy" });
  await assert.rejects(chat(failing).complete(CHAT_INPUT), { message: "provider 503" });
  await assert.rejects(speech(failing).speak("hello"), { message: "speech 503" });
  await assert.rejects(emailer(failing).send(EMAIL), { message: "email provider 503" });
  await assert.rejects(payments(failing).getPayment("pay_1"), (e) => e instanceof NervixPayError && e.code === "payments:read");
});

test("a network failure that is not an abort passes through unchanged", async () => {
  const refused = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(chat(refused).complete(CHAT_INPUT), { name: "TypeError", message: "fetch failed" });
  await assert.rejects(payments(refused).getPayment("pay_1"), { name: "TypeError", message: "fetch failed" });
});
