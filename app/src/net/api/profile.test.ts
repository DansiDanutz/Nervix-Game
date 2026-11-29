import test from "node:test";
import assert from "node:assert/strict";
import type { Call } from "./http.ts";
import { profileEndpoints } from "./profile.ts";

test("completeProfile posts the chosen display name to /me/profile", async () => {
  const calls: unknown[][] = [];
  const call = (async (path: string, body?: unknown, method?: string) => {
    calls.push([path, body, method]);
    return { ok: true, level: "browse" };
  }) as Call;
  const result = await profileEndpoints(call).completeProfile("Ana");
  assert.deepEqual(calls, [["/me/profile", { displayName: "Ana" }, undefined]]);
  assert.deepEqual(result, { ok: true, level: "browse" });
});
