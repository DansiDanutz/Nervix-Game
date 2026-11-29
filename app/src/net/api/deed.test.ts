import test from "node:test";
import assert from "node:assert/strict";
import type { Call } from "./http.ts";
import { DeedShapeError, deedEndpoints, parseDeed, parsePlots } from "./deed.ts";

const deedBody = {
  member: true,
  merchant: { id: "mer_a", name: "Shop A", status: "pending" },
  house: { propertyId: "prop_a", plotId: "slot-14", stage: "construction", slug: "shop-a", publishedAt: null },
  hold: { plotId: "slot-14", propertyId: "prop_a", expiresAt: "2026-12-01T10:00:00.000Z" },
  profile: { welcome: "Hi", decor: { theme: "gallery", accent: "#336699" } },
  passport: { status: "ready" },
  publishBlocker: "unverified_merchant",
  holdTtlMinutes: 2880,
};

test("parseDeed reads the server's deed and freezes it", () => {
  const d = parseDeed(deedBody);
  assert.equal(d.house?.stage, "construction");
  assert.deepEqual(d.profile, { welcome: "Hi", theme: "gallery", accent: "#336699" });
  assert.equal(d.passportStatus, "ready");
  assert.equal(d.publishBlocker, "unverified_merchant");
  assert.ok(Object.isFrozen(d) && Object.isFrozen(d.house));
  const empty = parseDeed({ ...deedBody, merchant: null, house: null, hold: null, profile: null, passport: null, publishBlocker: "plot_required" });
  assert.deepEqual([empty.merchant, empty.house, empty.hold], [null, null, null]);
});

test("parseDeed refuses shapes it does not know instead of repairing them", () => {
  for (const bad of [null, { ...deedBody, member: "yes" }, { ...deedBody, holdTtlMinutes: 0 }, { ...deedBody, house: { ...deedBody.house, stage: "demolished" } },
    { ...deedBody, merchant: { ...deedBody.merchant, status: "trusted" } }, { ...deedBody, hold: { plotId: "slot 14" } }]) {
    assert.throws(() => parseDeed(bad), DeedShapeError);
  }
});

test("parsePlots keeps plot id and district only", () => {
  assert.deepEqual(parsePlots({ plots: [{ plotId: "slot-14", district: "merchant-quarter", template: "x" }] }), [{ plotId: "slot-14", district: "merchant-quarter" }]);
  assert.throws(() => parsePlots({ plots: [{ plotId: "" }] }), DeedShapeError);
});

test("the endpoints send only ids and the draft, with the right method and path", async () => {
  const calls: [string, unknown, unknown][] = [];
  const house = { propertyId: "prop_a", plotId: "slot-14", stage: "open", slug: "shop-a", publishedAt: "2026-11-29T00:00:00.000Z" };
  const call = (async (path: string, body?: unknown, method?: string) => {
    calls.push([path, body, method]);
    return { house, released: true };
  }) as Call;
  const api = deedEndpoints(call);
  await api.holdPlot("slot-14");
  await api.releasePlot("slot-14");
  await api.saveDraft("prop_a", { name: "Shop A", decor: { theme: "cafe" } });
  assert.equal((await api.publish("prop_a")).stage, "open");
  await api.unpublish("prop_a");
  assert.deepEqual(calls, [
    ["/plots/slot-14/hold", {}, undefined],
    ["/plots/slot-14/hold", {}, "DELETE"],
    ["/houses/prop_a/draft", { name: "Shop A", decor: { theme: "cafe" } }, "PATCH"],
    ["/houses/prop_a/publish", {}, undefined],
    ["/houses/prop_a/unpublish", {}, undefined],
  ]);
});

test("B4: nameLocked is the server's flag; an older server without it reads as unlocked", () => {
  assert.equal(parseDeed({ ...deedBody, nameLocked: true }).nameLocked, true);
  assert.equal(parseDeed(deedBody).nameLocked, false);
  assert.throws(() => parseDeed({ ...deedBody, nameLocked: "yes" }), DeedShapeError);
});
