import test from "node:test";
import assert from "node:assert/strict";
import { embeddingOf, houseSites, SITE_SANDBOX } from "./houseSite.ts";

const GAME = "https://world.example";
const house = (appUrl: string | null, websiteUrl: string | null = null, showApp?: boolean) => ({
  appUrl,
  profile: { welcome: null, decor: {}, display: showApp === undefined ? {} : { showApp }, websiteUrl, updatedAt: null },
});
const known = (...frameAncestors: string[][]) => ({ known: true, frameAncestors, sameOriginOnly: false });

test("a house lists its app, then its website", () => {
  assert.deepEqual(houseSites(house("https://a.example/", "https://b.example/shop"), GAME).map((s) => [s.kind, s.host]), [["app", "a.example"], ["website", "b.example"]]);
  assert.deepEqual(houseSites(house("https://a.example", "https://a.example/"), GAME).map((s) => s.kind), ["app"]);
  assert.deepEqual(houseSites(null, GAME), []);
});

test("a hidden app is not listed, its website still is", () => {
  assert.deepEqual(houseSites(house("https://a.example/", "https://a.example/", false), GAME).map((s) => s.kind), ["website"]);
});

test("only public-looking https addresses off the game's own host are shown", () => {
  for (const url of ["http://a.example/", "javascript:alert(1)", "data:text/html,x", "https://u:p@a.example/", "not a url", `${GAME}/admin`, "https://world.example:8443/"]) {
    assert.deepEqual(houseSites(house(url), GAME), [], url);
  }
});

test("the site's framing headers decide", () => {
  assert.equal(embeddingOf(known(), GAME), "allowed");
  assert.equal(embeddingOf({ ...known(), sameOriginOnly: true }, GAME), "refused");
  assert.equal(embeddingOf({ ...known(), known: false }, GAME), "unknown");
  for (const source of ["*", "https:", GAME, "world.example", "https://*.example", "https://world.example:443"]) assert.equal(embeddingOf(known([source]), GAME), "allowed", source);
  for (const source of ["'none'", "'self'", "https://other.example", "https://*.world.example", "http:", "https://world.example:444", ""]) assert.equal(embeddingOf(known([source]), GAME), "refused", source);
  assert.equal(embeddingOf(known([]), GAME), "refused", "an empty list allows nobody");
  assert.equal(embeddingOf(known(["*"], ["'none'"]), GAME), "refused", "every policy must allow the game");
});

test("the frame can never navigate the game", () => {
  assert.doesNotMatch(SITE_SANDBOX, /top-navigation|allow-modals|allow-downloads/);
});

test("a NervixPay address is never a house's site, so a checkout cannot open by itself", () => {
  for (const url of ["https://nervixpay.live/l/abc", "https://NERVIXPAY.live./l/abc", "https://pay.nervixpay.live/"]) {
    assert.deepEqual(houseSites(house(url, url), GAME), [], url);
  }
  assert.equal(houseSites(house("https://notnervixpay.live/"), GAME).length, 1, "another domain with a similar name");
  assert.equal(houseSites(house("https://nervixpay.live.example.com/"), GAME).length, 1);
});
