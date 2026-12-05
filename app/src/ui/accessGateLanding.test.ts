import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ACCESS_TIERS, WORLD_HIGHLIGHTS } from "./accessGateContent.ts";

const APP_ROOT = new URL("../../", import.meta.url);
const readApp = (rel: string) => readFileSync(new URL(rel, APP_ROOT), "utf8");

test("landing page provides accessible mobile/tablet navigation below 960px with 44px touch targets", () => {
  const tsx = readApp("src/ui/AccessGate.tsx");
  const css = readApp("src/ui/AccessGate.css");

  assert.match(tsx, /className="gate__nav-toggle"/);
  assert.match(tsx, /aria-expanded=\{navOpen\}/);
  assert.match(tsx, /aria-controls="gate-nav-links"/);
  assert.match(tsx, /href="#cast"/);
  assert.match(tsx, /href="#city"/);
  assert.match(tsx, /href="#access"/);

  assert.match(css, /\.gate__nav-toggle\s*\{[^}]*min-height:\s*44px;/s);
  assert.match(css, /\.gate__nav-links\.is-open\s*\{\s*display:\s*flex;/s);
  assert.match(css, /\.gate__nav-links a\s*\{[^}]*min-height:\s*44px;/s);
});

test("landing page unlocks native viewport scrolling so PageDown works on initial load", () => {
  const css = readApp("src/ui/AccessGate.css");

  assert.match(css, /html:has\(\.gate\)[\s\S]*?overflow-y:\s*visible;/);
  const gateBlock = /\.gate\s*\{([^}]*)\}/.exec(css);
  assert.ok(gateBlock, ".gate rule exists");
  assert.doesNotMatch(gateBlock[1], /position:\s*absolute/, ".gate must not trap viewport scroll in an absolute container");
  assert.doesNotMatch(gateBlock[1], /overflow-y:\s*auto/, ".gate must not create a trapped inner vertical scroller");
});

test("landing page renders a semantic footer landmark with Privacy, Terms, and Support and no dead legal links", () => {
  const tsx = readApp("src/ui/AccessGate.tsx");

  assert.match(tsx, /<\/main>\s*<footer className="gate__footer"/, "footer is a top-level contentinfo landmark outside <main>");
  assert.match(tsx, /id="gate-footer-privacy"[^>]*>Privacy</);
  assert.match(tsx, /id="gate-footer-terms"[^>]*>Terms</);
  assert.match(tsx, /id="gate-footer-support"[^>]*>Support</);
  assert.doesNotMatch(tsx, /href="\/(privacy|terms|support)"/, "no dead 404 legal links");
});

test("landing page copy removes internal jargon and meets contrast and touch-target minimums", () => {
  const tsx = readApp("src/ui/AccessGate.tsx");
  const css = readApp("src/ui/AccessGate.css");

  assert.doesNotMatch(tsx, /\bAV2\b/);
  assert.doesNotMatch(tsx, /client-side tricks/i);
  for (const h of WORLD_HIGHLIGHTS) assert.doesNotMatch(`${h.value} ${h.label}`, /\bAV2\b/);
  for (const t of ACCESS_TIERS) assert.doesNotMatch(`${t.title} ${t.body}`, /client-side tricks|\bAV2\b/i);

  // Passwordless 6-digit email code flow is explained clearly.
  assert.match(tsx, /Passwordless/i);
  assert.match(tsx, /6-digit/);

  // Disabled primary button uses explicit high-contrast colors rather than faint opacity.
  const disabledBtn = /\.gate__primary-btn:disabled\s*\{([^}]*)\}/.exec(css);
  assert.ok(disabledBtn, "disabled button rule exists");
  assert.doesNotMatch(disabledBtn[1], /opacity:\s*0\.5/);
  assert.match(css, /\.gate__link\s*\{[^}]*min-height:\s*44px;/s);
  assert.match(css, /\.gate__scene-btn\s*\{[^}]*min-height:\s*44px;/s);
  assert.match(css, /\.gate__footer-links a\s*\{[^}]*min-height:\s*44px;/s);
});

test("app/index.html has SEO, OpenGraph, Twitter, and canonical metadata, and app/public/robots.txt exists", () => {
  const html = readApp("index.html");
  assert.match(html, /<meta[^>]+name="description"[^>]+content="[^"]{40,}"/s);
  assert.match(html, /<link[^>]+rel="canonical"[^>]+href="https:\/\/world\.nervixpay\.live\/"/);
  assert.match(html, /<meta[^>]+property="og:title"/);
  assert.match(html, /<meta[^>]+property="og:description"/);
  assert.match(html, /<meta[^>]+property="og:image"/);
  assert.match(html, /<meta[^>]+property="og:url"/);
  assert.match(html, /<meta[^>]+name="twitter:card"[^>]+content="summary_large_image"/);

  assert.ok(existsSync(new URL("public/robots.txt", APP_ROOT)), "app/public/robots.txt exists");
  const robots = readApp("public/robots.txt");
  assert.match(robots, /User-agent:\s*\*/);
  assert.match(robots, /Allow:\s*\//);
  assert.match(robots, /Disallow:\s*\/api\//);
});
