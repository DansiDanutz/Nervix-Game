/**
 * The one HTTP helper. The browser talks to the demo server; no credentials are
 * stored here and no authoritative amount is ever taken from the client.
 */

// Same-origin: Vite proxies /api to the local backend, so the session cookie
// is first-party and no credentialed CORS is needed.
export const BASE = "/api";

/** Server error with its machine-readable code (e.g. cross_owner). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** The rest of the refusal body (for example lockedName on name_locked); data, never instructions. */
  readonly details: Readonly<Record<string, unknown>>;
  constructor(status: number, code: string, message: string, details: Readonly<Record<string, unknown>> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

export type Method = "PATCH" | "PUT" | "DELETE";

export type Call = <T>(path: string, body?: unknown, method?: Method) => Promise<T>;

export function createCall(fetchImpl: typeof fetch): Call {
  return async function call<T>(path: string, body?: unknown, method?: Method): Promise<T> {
    const res = await fetchImpl(`${BASE}${path}`, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const raw: unknown = await res.json().catch(() => ({}));
      const detail = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as { error?: string; message?: string } & Record<string, unknown>;
      const { error, message, ...details } = detail;
      throw new ApiError(res.status, typeof error === "string" ? error : "error", typeof message === "string" ? message : `${res.status} ${path}`, details);
    }
    return (await res.json()) as T;
  };
}

/** Resolves the global fetch at call time, as the original client did. */
export const call: Call = createCall(((...args: Parameters<typeof fetch>) => fetch(...args)) as typeof fetch);
