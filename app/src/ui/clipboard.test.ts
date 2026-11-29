import test from "node:test";
import assert from "node:assert/strict";
import { copyText } from "./clipboard.ts";

test("copyText uses the async clipboard when there is one", async () => {
  const written: string[] = [];
  const ok = await copyText("nervix-verify=abc", { clipboard: { writeText: async (t: string) => { written.push(t); } }, fallback: () => false });
  assert.equal(ok, true);
  assert.deepEqual(written, ["nervix-verify=abc"]);
});

test("copyText falls back to selecting the text when the clipboard is missing or refuses", async () => {
  const fallen: string[] = [];
  const fallback = (t: string) => { fallen.push(t); return true; };
  assert.equal(await copyText("a", { clipboard: undefined, fallback }), true);
  assert.equal(await copyText("b", { clipboard: { writeText: async () => { throw new Error("denied"); } }, fallback }), true);
  assert.deepEqual(fallen, ["a", "b"]);
  assert.equal(await copyText("c", { clipboard: undefined, fallback: () => false }), false, "both failing reports false");
});
