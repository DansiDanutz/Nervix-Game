import test from "node:test";
import assert from "node:assert/strict";
import { retireSocket } from "./presenceCore.ts";

test("retiring a connecting socket waits for its handshake before closing", () => {
  let closes = 0;
  const ws = { readyState: 0, onopen: null as null | (() => void), onmessage: null, onclose: null, onerror: null, close() { closes++; } };
  retireSocket(ws as unknown as WebSocket);
  assert.equal(closes, 0, "closing CONNECTING makes Chrome report a failed connection");
  ws.readyState = 1;
  ws.onopen?.();
  assert.equal(closes, 1);
  assert.equal(ws.onopen, null);
});

test("retiring an open socket closes it immediately without stale callbacks", () => {
  let closes = 0;
  const ws = { readyState: 1, onopen: () => {}, onmessage: () => {}, onclose: () => { throw Error("stale callback"); }, onerror: () => {}, close() { closes++; this.onclose?.(); } };
  retireSocket(ws as unknown as WebSocket);
  assert.equal(closes, 1);
  assert.equal(ws.onclose, null);
});
