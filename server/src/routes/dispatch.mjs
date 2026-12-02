/**
 * The HTTP request handler: route lookup, body parsing and error-to-status
 * mapping. The body is read before the handler runs, so the readers cap it
 * (T29, MAX_BODY_BYTES in http.mjs): an oversized body is answered 413 here,
 * before any handler, rate limit or webhook signature check.
 */

import { AccessError } from "../entitlement.mjs";
import { HouseProfileError } from "../house-authority.mjs";
import { send, readJson, readRaw, statusAndBody, BodyError, discardBody } from "./http.mjs";
import { matchRoute } from "./index.mjs";
import { hostRefusal, rawBodyRefusal, writeRefusal } from "./write-guard.mjs";

const BODY_METHODS = ["POST", "PATCH", "PUT"];

const ACCESS_STATUS = Object.freeze({ unauthorized: 401, unknown_property: 404, unknown_merchant: 404, cap_reached: 429, client_unattributed: 503 });
const FORBIDDEN = 403;
const BAD_REQUEST = 400;
const SERVER_ERROR = 500;
const LOCAL_ORIGIN = "http://localhost";

function errorResponse(res, error) {
  if (error instanceof AccessError) return send(res, ACCESS_STATUS[error.code] ?? FORBIDDEN, { error: error.code, message: error.message });
  if (error instanceof HouseProfileError) return send(res, BAD_REQUEST, { error: "invalid_profile", message: error.message });
  if (error?.name === "agent_error") return send(res, SERVER_ERROR, { error: "agent_error", message: error.message });
  if (error instanceof TypeError || error instanceof ReferenceError || !error?.name) {
    console.error(`request failed: ${error?.stack ?? error}`);
    return send(res, SERVER_ERROR, { error: "server_error", message: "internal error" });
  }
  return send(res, BAD_REQUEST, { error: error.name, message: error.message });
}

/**
 * Answers a body the readers refused (http.mjs BodyError), then drops what is
 * left of it within the drain limits, so the client reads the answer and the
 * connection is either reusable or closed.
 */
function refuseBody(req, res, error) {
  send(res, error.status, { error: error.code, message: error.message });
  discardBody(req);
}

/** The request URL, parsed against a fixed origin: the Host header never takes part, and "//x" stays a path. Null when unparseable. */
function requestUrl(rawUrl) {
  const raw = String(rawUrl ?? "/");
  if (!raw.startsWith("/")) return null;
  try {
    return new URL(`${LOCAL_ORIGIN}${raw}`);
  } catch {
    return null;
  }
}

/**
 * `allowedOrigins`: extra page origins whose cookie-authenticated writes are
 * accepted (the presence allow-list, PRESENCE_ALLOWED_ORIGINS).
 * `trustedHosts`: when set, the only Host names served (DNS-rebinding guard
 * for runs that hand out devCode; see startup-guard.mjs). Null serves any Host.
 */
export function createRequestHandler(routes, { allowedOrigins = [], trustedHosts = null } = {}) {
  return async (req, res) => {
    const misdirected = hostRefusal(req, trustedHosts);
    if (misdirected) return send(res, misdirected.status, { error: misdirected.error, message: misdirected.message });
    const url = requestUrl(req.url);
    if (!url) return send(res, BAD_REQUEST, { error: "bad_request", message: "malformed request URL" });
    const path = url.pathname.replace(/\/$/, "") || "/";
    const { handler, params: pathParams } = matchRoute(routes, req.method, path);

    const params = { ...Object.fromEntries(url.searchParams.entries()), ...pathParams, req, res };
    if (!handler) return send(res, 404, { error: "not_found", path });
    try {
      // Inside the try: the guards decode the session cookie, and a malformed one must still get a response.
      if (handler.rawBody) {
        // Raw-body routes (write-guard.mjs rawBodyRoute) read the bytes themselves; the stream stays unread until here.
        const refusal = rawBodyRefusal(req, allowedOrigins, handler.rawBody);
        if (refusal) return send(res, refusal.status, { error: refusal.error, message: refusal.message });
        const raw = await readRaw(req);
        // A raw-body webhook answers with its own status (non-2xx on rejection, plan 4.1).
        return send(res, ...statusAndBody(await handler({ raw, headers: req.headers }, params)));
      }
      const refusal = writeRefusal(req, allowedOrigins);
      if (refusal) return send(res, refusal.status, { error: refusal.error, message: refusal.message });
      const body = BODY_METHODS.includes(req.method) ? await readJson(req) : {};
      return send(res, ...statusAndBody(await handler(body, params)));
    } catch (error) {
      if (error instanceof BodyError) return refuseBody(req, res, error);
      return errorResponse(res, error);
    }
  };
}
