/**
 * The API's node:http server, with deadlines for receiving a request.
 *
 * Node's defaults give a client 60 s to send its headers and 300 s to send
 * the whole request, so a connection that sends a byte now and then is held
 * for minutes. No request to this API needs that: a body is at most 64 KiB
 * (MAX_BODY_BYTES in routes/http.mjs). These are the public demo proxy's own
 * values (scripts/deploy/serve.mjs), so the API is no softer when something
 * else, or nothing, is in front of it. They bound receiving the request only:
 * a slow handler and an upgraded presence socket are not affected.
 *
 * Node acts on a passed deadline at its next connection check, so the check
 * interval is part of the bound: with Node's 30 s the deadlines above would
 * be 45 s and 60 s in effect. With 5 s they are at most 20 s and 35 s.
 *
 * A request Node itself refuses (two Content-Length headers, Content-Length
 * with Transfer-Encoding, headers over 16 KiB, a passed deadline) never
 * reaches the dispatcher. Node's own reply is a bare status line, so the
 * `clientError` handler here answers in the API's envelope, with the headers
 * every API response carries, and closes the connection. It writes nothing
 * for a request that was answered before its body arrived (a refused or
 * unread body, routes/dispatch.mjs): that connection is only closed.
 *
 * The deadlines bound one connection; connection-cap.mjs bounds how many are
 * open at once, in total (`server.maxConnections`, upgraded presence sockets
 * included) and per remote address.
 */

import http from "node:http";
import { CONNECTION_DEFAULTS, createConnectionGate, createRefusalLog } from "./connection-cap.mjs";
import { JSON_CONTENT_TYPE, SECURITY_HEADERS } from "./routes/http.mjs";

export const HEADERS_TIMEOUT_MS = 15_000;
export const REQUEST_TIMEOUT_MS = 30_000;
export const CONNECTIONS_CHECK_INTERVAL_MS = 5_000;

/** What the client is told, by the code of the error Node's parser or connection check raised. Any other is a 400. */
const CLIENT_ERRORS = Object.freeze({
  HPE_HEADER_OVERFLOW: Object.freeze({ status: 431, reason: "Request Header Fields Too Large", error: "headers_too_large", message: "request headers are too large" }),
  HPE_CHUNK_EXTENSIONS_OVERFLOW: Object.freeze({ status: 413, reason: "Payload Too Large", error: "payload_too_large", message: "request chunk extensions are too large" }),
  ERR_HTTP_REQUEST_TIMEOUT: Object.freeze({ status: 408, reason: "Request Timeout", error: "request_timeout", message: "the request took too long to arrive" }),
});
const MALFORMED = Object.freeze({ status: 400, reason: "Bad Request", error: "bad_request", message: "malformed HTTP request" });

/** The whole HTTP/1.1 response as text: after a parse error there is no ServerResponse to write it with. Fixed text, nothing of the request. */
function rawReply({ status, reason, error, message }) {
  const body = JSON.stringify({ error, message });
  const headers = { "content-type": JSON_CONTENT_TYPE, ...SECURITY_HEADERS, "content-length": Buffer.byteLength(body), connection: "close" };
  const lines = Object.entries(headers).map(([name, value]) => `${name}: ${value}`);
  return [`HTTP/1.1 ${status} ${reason}`, ...lines, "", body].join("\r\n");
}

const REPLIES = Object.freeze(Object.fromEntries(Object.entries(CLIENT_ERRORS).map(([code, refusal]) => [code, rawReply(refusal)])));
const MALFORMED_REPLY = rawReply(MALFORMED);

/**
 * The request and response last handed to the handler on each connection.
 * A connection serves one request at a time (Node holds a pipelined request
 * back until the answer before it has finished), so this is the exchange an
 * error on the socket falls into, or follows.
 */
const lastExchange = new WeakMap();
const rememberExchange = (req, res) => lastExchange.set(req.socket, Object.freeze({ req, res }));

/**
 * True when nothing more may be written to `socket`: an answer is on the wire
 * for it and is not finished (a second would be read as part of the first),
 * or one was finished before its request had arrived whole, which the
 * dispatcher does for every body it refuses or never reads. In that case the
 * error (the body stalling past the deadline, or not parsing) belongs to a
 * request that has had its answer, and a second would be read as the answer
 * to a request never made.
 */
function alreadyAnswered(socket) {
  const last = lastExchange.get(socket);
  if (!last?.res.headersSent) return false;
  return !last.res.writableFinished || !last.req.complete;
}

/**
 * Answers a request Node refused, then closes the connection. Nothing is
 * written when the socket cannot take it (the client reset it) or when the
 * request the error belongs to has its answer already (alreadyAnswered).
 */
function onClientError(error, socket) {
  if (!socket.writable || alreadyAnswered(socket)) return void socket.destroy();
  socket.write(REPLIES[error?.code] ?? MALFORMED_REPLY);
  socket.destroySoon();
}

/**
 * A server (not listening) for `handler`. The deadline options exist so tests
 * can use milliseconds; the connection caps are the entry point's validated
 * configuration (loadConnectionConfig), and `exemptAddress` lets a test count
 * loopback like any other address. `onRefused(kind)` hears of each
 * connection a cap refused; by default they are counted and logged at a
 * bounded rate (createRefusalLog).
 */
export function createApiServer(handler, options = {}) {
  const {
    headersTimeoutMs = HEADERS_TIMEOUT_MS,
    requestTimeoutMs = REQUEST_TIMEOUT_MS,
    connectionsCheckingInterval = CONNECTIONS_CHECK_INTERVAL_MS,
    maxConnections = CONNECTION_DEFAULTS.maxConnections,
    maxPerAddress = CONNECTION_DEFAULTS.maxPerAddress,
    exemptAddress,
    onRefused = createRefusalLog().note,
  } = options;
  const server = http.createServer({ headersTimeout: headersTimeoutMs, requestTimeout: requestTimeoutMs, connectionsCheckingInterval }, handler);
  server.maxConnections = maxConnections;
  const gate = createConnectionGate({ maxPerAddress, exemptAddress, onRefused });
  // Node closes a connection past maxConnections itself and says so with `drop`.
  server.on("drop", () => onRefused("total"));
  return server.on("connection", gate.onConnection).on("request", rememberExchange).on("clientError", onClientError);
}
