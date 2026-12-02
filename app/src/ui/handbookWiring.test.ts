import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level guards for the Traveller's Handbook panel (W3): .tsx cannot run under node --test.
// Behaviour in a real browser: app/e2e/handbook.spec.ts.
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

test("the Handbook is one more registered side panel, labelled Handbook", () => {
  const side = read("features", "sidePanels.tsx");
  assert.match(side, /import \{ handbookPanel \} from "\.\/handbookPanel"/);
  assert.match(side, /register\([\s\S]*handbookPanel,/);
  const feature = read("features", "handbookPanel.tsx");
  assert.match(feature, /HANDBOOK_PANEL_ID = "handbook"/);
  assert.match(feature, /slot: "side"/);
  assert.match(feature, />Handbook<\/button>/);
  assert.match(feature, /className="app__account"/, "the same menu button as every other entry");
});

test("nothing shows until the player opens it from the menu", () => {
  const feature = read("features", "handbookPanel.tsx");
  // Rendered only while open (PanelHost starts with every panel closed, SideMenu with the menu collapsed).
  assert.match(feature, /isOpen\(HANDBOOK_PANEL_ID\) && <HandbookPanel/);
  assert.match(feature, /entered && \(/, "no entry behind the gate");
  assert.doesNotMatch(feature, /useEffect\(\(\) => \{?\s*setOpen/, "no effect opens it");
  assert.doesNotMatch(feature, /localStorage|sessionStorage/, "it never remembers being open");
  assert.match(feature, /button\.current\?\.focus\(\)/, "focus returns to the menu button on close");
  // The panel's styles apply to the panel only: nothing in them can paint on the first frame.
  const selectors = [...read("ui", "HandbookPanel.css").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(^|[{}])\s*([^{}@]+)\{/g)].map((m) => m[2].trim());
  assert.ok(selectors.length > 5);
  for (const selector of selectors) {
    for (const part of selector.split(",")) assert.match(part.trim(), /^(\.panel )?\.handbook(__[a-z-]+)?\b/, `selector ${part.trim()}`);
  }
});

test("the Handbook has no keyboard shortcut and leaves the shell and the input code alone", () => {
  const feature = read("features", "handbookPanel.tsx");
  const panel = read("ui", "HandbookPanel.tsx");
  for (const src of [feature, panel]) {
    assert.doesNotMatch(src, /addEventListener\(\s*"key/, "no global key listener");
    assert.doesNotMatch(src, /accessKey|aria-keyshortcuts/);
  }
  assert.doesNotMatch(feature, /Handbook \(/, "no key hint in the label");
  assert.doesNotMatch(read("App.tsx"), /handbook/i, "App.tsx is untouched");
  const input = sourceFiles(join(SRC, "input")).filter((file) => /handbook/i.test(readFileSync(file, "utf8")));
  assert.deepEqual(input, []);
});

test("the panel is a labelled dialog with real headings, a labelled search and a live result line", () => {
  const panel = read("ui", "HandbookPanel.tsx");
  assert.match(panel, /import "\.\/HandbookPanel\.css";/);
  assert.match(panel, /<section className="panel handbook" role="dialog" aria-modal="true" aria-labelledby=\{titleId\}/);
  assert.match(panel, /<h2 id=\{titleId\}[^>]*tabIndex=\{-1\}/);
  assert.match(panel, /<h3 /);
  assert.match(panel, /<h4 /);
  assert.match(panel, /<dl /, "the glossary is a definition list");
  assert.match(panel, /<label htmlFor=\{searchId\}/);
  assert.match(panel, /<input\s+id=\{searchId\}[\s\S]*?type="search"/);
  assert.match(panel, /maxLength=\{QUERY_MAX_CHARS\}/);
  assert.match(panel, /role="status"/);
  assert.match(panel, /<kbd /, "key names are marked up as keys");
  assert.match(panel, /aria-label="Close handbook"/);
  assert.doesNotMatch(panel, /dangerouslySetInnerHTML/);
});

test("the panel shows the handbook data through the search model, with nothing written twice", () => {
  const panel = read("ui", "HandbookPanel.tsx");
  assert.match(panel, /searchHandbook\(HANDBOOK, query\)/);
  assert.match(panel, /resultSummary\(view\)/);
  assert.match(panel, /segmentsOf\(/);
  assert.match(panel, /view\.sections\.map\(/);
  assert.match(panel, /view\.empty &&/);
  for (const heading of ["Getting around", "Who can do what", "Questions people ask", "Glossary"]) {
    assert.ok(!panel.includes(heading), `"${heading}" comes from handbookContent.ts`);
  }
});

test("focus moves in on open and stays in, Esc closes it, and Esc in the search field clears the search first", () => {
  const panel = read("ui", "HandbookPanel.tsx");
  assert.match(panel, /title\.current\?\.focus\(/);
  // The sheet covers the controls under it, so Tab loops inside it (behaviour: e2e/handbook.spec.ts).
  assert.match(panel, /onKeyDown=\{loopFocus\}/);
  assert.match(panel, /if \(e\.key !== "Tab"\) return;/);
  assert.match(panel, /useEscapeLayer\(true, onClose\)/);
  // The shell ignores keys typed in a field (input/keys.ts isTypingTarget), so the field handles its own Esc.
  assert.match(panel, /e\.key !== "Escape"/);
  assert.match(panel, /if \(query === ""\) onClose\(\);\s*else setQuery\(""\);/);
});

test("the styles keep focus visible, text wrapping and the panel inside the viewport", () => {
  assert.ok(existsSync(join(SRC, "ui", "HandbookPanel.css")));
  const css = read("ui", "HandbookPanel.css");
  assert.match(css, /:focus-visible/);
  assert.match(css, /outline:\s*2px solid/);
  assert.match(css, /overflow-wrap:\s*anywhere/);
  assert.match(css, /overflow-y:\s*auto/);
  assert.match(css, /width:\s*min\(\d+px, calc\(100vw - \d+px\)\)/, "never wider than the screen");
  assert.match(css, /[^-]height:\s*calc\(100dvh - \d+px\)/, "never taller than the screen");
  assert.match(css, /@media \(max-width: 900px\)/, "the phone layout the side column switches to");
  assert.doesNotMatch(css, /animation|transition/, "nothing moves, so reduced motion needs no rule");
});
