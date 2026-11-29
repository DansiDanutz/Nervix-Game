import test from "node:test";
import assert from "node:assert/strict";
import type { Call } from "./http.ts";
import { DraftCatalogueShapeError, draftCatalogueEndpoints, ownCatalogue } from "./draftCatalogue.ts";

function recorder(replies: readonly unknown[]) {
  const calls: [string, unknown, string | undefined][] = [];
  let i = 0;
  const call = (async (path: string, body?: unknown, method?: string) => {
    calls.push([path, body, method]);
    return replies[i++];
  }) as Call;
  return { calls, call };
}

const BUILDER = Object.freeze({ id: "bld_abc", ownerId: "usr_me", name: "Walker Lamp Works", appUrl: null, offerings: [] });

test("ownCatalogue picks the caller's catalogue, never another owner's", () => {
  const other = { ...BUILDER, id: "bld_other", ownerId: "usr_x" };
  assert.equal(ownCatalogue([other, BUILDER], "usr_me")?.id, "bld_abc");
  assert.equal(ownCatalogue([other], "usr_me"), null);
  assert.equal(ownCatalogue([BUILDER], ""), null, "no session, no catalogue");
});

test("addDraftListing reuses the caller's catalogue and sends only the listing fields", async () => {
  const offering = { id: "off_1", name: "Brass Lamp", priceMinor: 2400, currency: "EUR" };
  const { calls, call } = recorder([{ builders: [BUILDER] }, { offering }]);
  const made = await draftCatalogueEndpoints(call).addDraftListing("usr_me", "Walker Lamp Works",
    { name: "Brass Lamp", description: "Hand made", priceMinor: 2400, currency: "EUR" });
  assert.equal(made.id, "off_1");
  assert.deepEqual(calls, [
    ["/builders", undefined, undefined],
    ["/builders/bld_abc/offerings", { name: "Brass Lamp", description: "Hand made", priceMinor: 2400, currency: "EUR" }, undefined],
  ]);
});

test("addDraftListing makes the catalogue first when the caller has none (B1)", async () => {
  const offering = { id: "off_1", name: "Brass Lamp", priceMinor: 2400, currency: "EUR" };
  const { calls, call } = recorder([{ builders: [{ ...BUILDER, ownerId: "usr_x", id: "bld_x" }] }, { builder: BUILDER }, { offering }]);
  await draftCatalogueEndpoints(call).addDraftListing("usr_me", "Walker Lamp Works",
    { name: "Brass Lamp", description: "Hand made", priceMinor: 2400, currency: "EUR" });
  assert.deepEqual(calls.map((c) => c.slice(0, 2)), [
    ["/builders", undefined],
    ["/builders", { name: "Walker Lamp Works" }],
    ["/builders/bld_abc/offerings", { name: "Brass Lamp", description: "Hand made", priceMinor: 2400, currency: "EUR" }],
  ]);
});

test("unknown shapes are refused, and catalogue ids are path-encoded", async () => {
  const bad = recorder([{ builders: "none" }]);
  await assert.rejects(draftCatalogueEndpoints(bad.call).addDraftListing("usr_me", "S", { name: "A", description: "B", priceMinor: 1, currency: "EUR" }), DraftCatalogueShapeError);
  const odd = recorder([{ builders: [{ ...BUILDER, id: "bld/../x" }] }, { offering: { id: "off_1", name: "A", priceMinor: 1, currency: "EUR" } }]);
  await draftCatalogueEndpoints(odd.call).addDraftListing("usr_me", "S", { name: "A", description: "B", priceMinor: 1, currency: "EUR" });
  assert.equal(odd.calls[1][0], "/builders/bld%2F..%2Fx/offerings");
  const noOffering = recorder([{ builders: [BUILDER] }, { error: "name_required" }]);
  await assert.rejects(draftCatalogueEndpoints(noOffering.call).addDraftListing("usr_me", "S", { name: "A", description: "B", priceMinor: 1, currency: "EUR" }), DraftCatalogueShapeError);
});
