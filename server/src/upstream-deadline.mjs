/**
 * Deadlines for outbound HTTP calls: a slow or silent upstream fails the
 * request with a typed error instead of hanging it. No URL, credential or
 * upstream body enters the error.
 */

/** fetch rejects with TimeoutError when AbortSignal.timeout fires, AbortError on a manual abort. */
const ABORT_NAMES = Object.freeze(["TimeoutError", "AbortError"]);

/** An upstream that did not answer in time; `service` is a fixed label, never a URL. */
export class UpstreamTimeoutError extends Error {
  constructor(service) {
    super(`${service} timed out`);
    this.name = "UpstreamTimeoutError";
    this.code = "timeout";
  }
}

export const isAbort = (error) => ABORT_NAMES.includes(error?.name);

/**
 * Runs `call(signal)` under a `timeoutMs` deadline. The signal also aborts a
 * body read, so read the body inside `call`. A timeout rejects with
 * `onTimeout()`; any other failure passes through unchanged.
 */
export async function withDeadline(timeoutMs, onTimeout, call) {
  try {
    return await call(AbortSignal.timeout(timeoutMs));
  } catch (error) {
    if (isAbort(error)) throw onTimeout();
    throw error;
  }
}
