/**
 * Replaceable model provider.
 *
 * `localProvider` (provider-local.mjs) is deterministic and offline: it answers
 * only from the merchant's approved knowledge and own catalogue, and returns
 * null when neither has the answer, so the agent says it does not know instead
 * of inventing one.
 *
 * `remoteProvider` talks to an OpenAI-compatible endpoint when configured.
 * Credentials stay server-side and are never logged.
 */

import { localProvider } from "./provider-local.mjs";
import { UpstreamTimeoutError, withDeadline } from "./upstream-deadline.mjs";

export { localProvider };

/** The model writes a whole reply, so a completion gets the longest upstream deadline. */
export const COMPLETION_TIMEOUT_MS = 30_000;
/** Synthesising one short reply's audio; well under a completion. */
export const SPEECH_TIMEOUT_MS = 20_000;

export function remoteProvider({ baseUrl, apiKey, model = "gpt-4o-mini", fetch = globalThis.fetch, timeoutMs = COMPLETION_TIMEOUT_MS }) {
  if (!baseUrl || !apiKey) throw new Error("remote provider needs baseUrl and apiKey");
  return {
    name: "remote",
    async complete({ system, context, message }) {
      return withDeadline(timeoutMs, () => new UpstreamTimeoutError("chat completion"), async (signal) => {
        const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: `${system}\nApproved knowledge:\n${context.knowledge.map((k) => `- ${k.text}`).join("\n")}` },
              { role: "user", content: message },
            ],
            temperature: 0.2,
          }),
          signal,
        });
        if (!res.ok) throw new Error(`provider ${res.status}`);
        const data = await res.json();
        return data.choices?.[0]?.message?.content ?? null;
      });
    },
  };
}

/** `options` ({ fetch, timeoutMs }) reach the remote provider; tests inject them. */
export function createProvider(env = process.env, options = {}) {
  if (env.AGENT_MODEL_BASE_URL && env.AGENT_MODEL_KEY) {
    return remoteProvider({ ...options, baseUrl: env.AGENT_MODEL_BASE_URL, apiKey: env.AGENT_MODEL_KEY, model: env.AGENT_MODEL_MODEL });
  }
  return localProvider;
}
/**
 * Replaceable speech provider. Returns null when no provider is configured, so
 * the client falls back to text (and to the browser's own speech synthesis).
 */
export function createSpeechProvider(env = process.env, { fetch = globalThis.fetch, timeoutMs = SPEECH_TIMEOUT_MS } = {}) {
  if (!env.SPEECH_BASE_URL || !env.SPEECH_KEY) {
    return { name: "none", available: false, async speak() { return null; } };
  }
  const base = env.SPEECH_BASE_URL.replace(/\/$/, "");
  const key = env.SPEECH_KEY;
  return {
    name: "remote",
    available: true,
    async speak(text) {
      return withDeadline(timeoutMs, () => new UpstreamTimeoutError("speech"), async (signal) => {
        const res = await fetch(`${base}/audio/speech`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
          body: JSON.stringify({ model: env.SPEECH_MODEL ?? "tts-1", voice: env.SPEECH_VOICE ?? "alloy", input: text }),
          signal,
        });
        if (!res.ok) throw new Error(`speech ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        return `data:audio/mpeg;base64,${buf.toString("base64")}`;
      });
    },
  };
}
