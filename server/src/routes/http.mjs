/** Low-level HTTP helpers shared by the dispatcher and route modules. */

/** Sent on every API response: no MIME sniffing, and no full URLs leaked in Referer. */
export const SECURITY_HEADERS = Object.freeze({ "x-content-type-options": "nosniff", "referrer-policy": "strict-origin" });

const HTTP_RESPONSE = Symbol("httpResponse");

/**
 * A handler result with its own status code. Handlers normally return a body
 * (sent as 200); a provider webhook must answer non-2xx on rejection, so it
 * returns httpResponse(status, body) and the dispatcher passes the status on.
 */
export const httpResponse = (status, body) => Object.freeze({ [HTTP_RESPONSE]: true, status, body });

/** [status, body] for a handler result: an httpResponse keeps its status, anything else is 200. */
export const statusAndBody = (result) => (result?.[HTTP_RESPONSE] ? [result.status, result.body] : [200, result]);

export const send = (res, code, body) => {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", ...SECURITY_HEADERS });
  res.end(JSON.stringify(body));
};

export async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function readRaw(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export function cookie(req, name) {
  const raw = req.headers.cookie ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
