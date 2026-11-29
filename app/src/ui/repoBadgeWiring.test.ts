import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level guards (.tsx cannot run under node --test). Behaviour: app/e2e/repo-badge.spec.ts.
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const SELF = fileURLToPath(import.meta.url);
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|css)$/.test(name) && path !== SELF ? [path] : [];
  });
}

test("the badge is shown in the world, on the landing card and in the guide", () => {
  assert.match(read("App.tsx"), /<RepoBadge variant="corner"/);
  assert.match(read("App.tsx"), /entered && !interior && <RepoBadge/, "hidden inside a house");
  assert.match(read("ui/AccessGate.tsx"), /<RepoBadge variant="inline"/);
  assert.match(read("ui/GuidePanel.tsx"), /data-testid="guide-repo-link"/);
});

test("both links open a new tab with noopener noreferrer and an accessible name", () => {
  const src = read("ui/RepoBadge.tsx");
  assert.equal((src.match(/target="_blank"/g) ?? []).length, 2);
  assert.equal((src.match(/rel=\{LINK_REL\}/g) ?? []).length, 2);
  assert.match(src, /aria-label=\{starAria\}/);
  assert.match(read("ui/GuidePanel.tsx"), /rel=\{LINK_REL\}/);
});

test("the browser never talks to GitHub: no api.github.com, buttons.github.io, script or frame", () => {
  const offenders = sourceFiles(SRC).filter((f) => /api\.github\.com|buttons\.github\.io|platform\.github\.com/.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
  assert.doesNotMatch(read("ui/RepoBadge.tsx"), /<iframe|<script/);
  assert.match(read("net/api/meta.ts"), /\/meta\/repo/);
});

test("the corner badge is keyboard focusable, clear of the HUD on phones and honours reduced motion", () => {
  const css = read("ui/RepoBadge.css");
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /max-width: 900px/);
  assert.doesNotMatch(css, /z-index/, "no z-index: the menu's panels must draw over it");
});
