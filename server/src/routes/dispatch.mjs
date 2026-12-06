/**
 * The HTTP request handler: route lookup, body parsing and error-to-status
 * mapping. The body is read before the handler runs, so the readers cap it
 * (T30, MAX_BODY_BYTES in http.mjs): an oversized body is answered 413 here,
 * before any handler, rate limit or webhook signature check. Whatever body is
 * left unread when a request is answered (refused before its body was read,
 * refused by the cap, or sent with a method that takes none) is dropped
 * within the drain limits (`replier`), never left to Node's unbounded drain.
 */

import { AccessError } from "../entitlement.mjs";
import { HouseProfileError } from "../house-authority.mjs";
import { send, readJson, readRaw, statusAndBody, BodyError, discardBody, jsonObject } from "./http.mjs";
import { matchRoute } from "./index.mjs";
import { hostRefusal, rawBodyRefusal, writeRefusal, OWN_BODY_SHAPE_ROUTES } from "./write-guard.mjs";

const BODY_METHODS = ["POST", "PATCH", "PUT"];

const ACCESS_STATUS = Object.freeze({ unauthorized: 401, unknown_property: 404, unknown_merchant: 404, cap_reached: 429, client_unattributed: 503 });
const FORBIDDEN = 403;
const BAD_REQUEST = 400;
const SERVER_ERROR = 500;
const LOCAL_ORIGIN = "http://localhost";

/**
 * The one way a request is answered: `reply(status, body)` sends it and, in
 * the same turn, starts dropping whatever body the request still carries
 * (http.mjs discardBody), so the client reads the answer and the connection
 * is reusable or closed. The same turn matters: on the tick after a response
 * finishes Node dumps a request nobody read, with no limit, and a dumped
 * request emits no data to count. `cacheControl` comes only from a handler's
 * httpResponse (routes/http.mjs); errors never pass one.
 */
const replier = (req, res) => (status, body, cacheControl = null) => {
  send(res, status, body, { head: req.method === "HEAD", cacheControl });
  discardBody(req);
};

function errorResponse(reply, error) {
  // A body the readers refused (http.mjs): its own status and code, and fixed text.
  if (error instanceof BodyError) return reply(error.status, { error: error.code, message: error.message });
  if (error instanceof AccessError) return reply(ACCESS_STATUS[error.code] ?? FORBIDDEN, { error: error.code, message: error.message });
  if (error instanceof HouseProfileError) return reply(BAD_REQUEST, { error: "invalid_profile", message: error.message });
  if (error?.name === "agent_error") return reply(SERVER_ERROR, { error: "agent_error", message: error.message });
  if (error instanceof TypeError || error instanceof ReferenceError || !error?.name) {
    console.error(`request failed: ${error?.stack ?? error}`);
    return reply(SERVER_ERROR, { error: "server_error", message: "internal error" });
  }
  return reply(BAD_REQUEST, { error: error.name, message: error.message });
}

/**
 * The parsed JSON body for the route `key`: a plain object, or a BodyError
 * (400 invalid_json), unless the route judges the shape of its own body
 * (write-guard.mjs OWN_BODY_SHAPE_ROUTES).
 */
async function jsonBody(req, key) {
  const parsed = await readJson(req);
  return OWN_BODY_SHAPE_ROUTES.includes(key) ? parsed : jsonObject(parsed);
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
    const reply = replier(req, res);
    const misdirected = hostRefusal(req, trustedHosts);
    if (misdirected) return reply(misdirected.status, { error: misdirected.error, message: misdirected.message });
    const url = requestUrl(req.url);
    if (!url) return reply(BAD_REQUEST, { error: "bad_request", message: "malformed request URL" });
    const path = url.pathname.replace(/\/$/, "") || "/";
    // Support HEAD /health probes using the GET /health handler with an empty body.
    const lookupMethod = req.method === "HEAD" && path === "/health" ? "GET" : req.method;
    const { key, handler, params: pathParams } = matchRoute(routes, lookupMethod, path);

    const params = { ...Object.fromEntries(url.searchParams.entries()), ...pathParams, req, res };
    if (!handler) return reply(404, { error: "not_found", path });
    try {
      // Inside the try: the guards decode the session cookie, and a malformed one must still get a response.
      if (handler.rawBody) {
        // Raw-body routes (write-guard.mjs rawBodyRoute) read the bytes themselves; the stream stays unread until here.
        const refusal = rawBodyRefusal(req, allowedOrigins, handler.rawBody);
        if (refusal) return reply(refusal.status, { error: refusal.error, message: refusal.message });
        const raw = await readRaw(req);
        // A raw-body webhook answers with its own status (non-2xx on rejection, plan 4.1).
        return reply(...statusAndBody(await handler({ raw, headers: req.headers }, params)));
      }
      const refusal = writeRefusal(req, allowedOrigins);
      if (refusal) return reply(refusal.status, { error: refusal.error, message: refusal.message });
      const body = BODY_METHODS.includes(req.method) ? await jsonBody(req, key) : {};
      return reply(...statusAndBody(await handler(body, params)));
    } catch (error) {
      return errorResponse(reply, error);
    }
  };
}
