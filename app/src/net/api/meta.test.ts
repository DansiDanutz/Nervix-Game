import test from "node:test";
import assert from "node:assert/strict";
import type { Call } from "./http.ts";
import { DEFAULT_REPO_URL, metaEndpoints, parseRepoMeta } from "./meta.ts";

test("repoMeta calls GET /meta/repo with no body and returns the parsed facts", async () => {
  const calls: [string, unknown, unknown][] = [];
  const call = (async (path: string, body?: unknown, method?: unknown) => {
    calls.push([path, body, method]);
    return { url: "https://github.com/acme/fork", stars: 4, license: "MIT" };
  }) as Call;
  assert.deepEqual(await metaEndpoints(call).repoMeta(), { url: "https://github.com/acme/fork", stars: 4, license: "MIT" });
  assert.deepEqual(calls, [["/meta/repo", undefined, undefined]]);
});

test("repoMeta never rejects: a failing route gives the default link and no count", async () => {
  const call = (async () => { throw new Error("offline"); }) as Call;
  assert.deepEqual(await metaEndpoints(call).repoMeta(), { url: DEFAULT_REPO_URL, stars: null, license: null });
});

test("parseRepoMeta keeps only the three fields and freezes the result", () => {
  const meta = parseRepoMeta({ url: DEFAULT_REPO_URL, stars: 0, license: "AGPL-3.0", extra: 1 });
  assert.deepEqual(Object.keys(meta), ["url", "stars", "license"]);
  assert.equal(meta.stars, 0);
  assert.ok(Object.isFrozen(meta));
});

test("parseRepoMeta rejects non-github urls, bad counts and odd licenses", () => {
  for (const url of ["javascript:alert(1)", "https://evil.example/a/b", "http://github.com/a/b", 5, undefined]) {
    assert.equal(parseRepoMeta({ url, stars: 1 }).url, DEFAULT_REPO_URL);
  }
  for (const stars of [-1, 1.5, "3", null, undefined, Number.NaN]) assert.equal(parseRepoMeta({ url: DEFAULT_REPO_URL, stars }).stars, null);
  assert.equal(parseRepoMeta({ url: DEFAULT_REPO_URL, stars: 1, license: "<b>" }).license, null);
  assert.deepEqual(parseRepoMeta("nope"), { url: DEFAULT_REPO_URL, stars: null, license: null });
});
