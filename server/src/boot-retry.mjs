/**
 * Bounded retry with exponential backoff for transient Postgres startup
 * errors (SQLSTATE 57P03: "the database system is starting up") during server
 * boot, so launchd/systemd units recover across Postgres restarts instead of
 * crash-looping immediately.
 */

export const PG_STARTING_UP = "57P03";

export const DEFAULT_BOOT_RETRY = Object.freeze({
  maxAttempts: 10,
  initialDelayMs: 500,
  maxDelayMs: 5_000,
});

/** True when `error` (or its cause) is Postgres SQLSTATE 57P03 (cannot_connect_now / starting up). */
export function isDatabaseStartingError(error) {
  return error?.code === PG_STARTING_UP || error?.cause?.code === PG_STARTING_UP;
}

/** Exponential backoff delay for 1-based `attempt`, capped at `maxDelayMs`. */
export function retryDelayMs(
  attempt,
  { initialDelayMs = DEFAULT_BOOT_RETRY.initialDelayMs, maxDelayMs = DEFAULT_BOOT_RETRY.maxDelayMs } = {},
) {
  return Math.min(maxDelayMs, initialDelayMs * (2 ** Math.max(0, attempt - 1)));
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `fn()` up to `maxAttempts` times when it rejects with Postgres 57P03.
 * Any other error is rethrown immediately without retrying.
 */
export async function retryOnDatabaseStarting(fn, options = {}) {
  const {
    maxAttempts = DEFAULT_BOOT_RETRY.maxAttempts,
    initialDelayMs = DEFAULT_BOOT_RETRY.initialDelayMs,
    maxDelayMs = DEFAULT_BOOT_RETRY.maxDelayMs,
    sleep = defaultSleep,
    onRetry = () => {},
  } = options;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (!isDatabaseStartingError(error) || attempt >= maxAttempts) throw error;
      const delayMs = retryDelayMs(attempt, { initialDelayMs, maxDelayMs });
      onRetry({ attempt, maxAttempts, delayMs, error });
      await sleep(delayMs);
    }
  }
}
