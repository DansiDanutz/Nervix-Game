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

test("the Handbook is one more registered side panel, labelled Handbook, and the menu's first entry", () => {
  const side = read("features", "sidePanels.tsx");
  assert.match(side, /import \{ handbookPanel \} from "\.\/handbookPanel"/);
  assert.match(side, /register\([\s\S]*handbookPanel,/);
  const feature = read("features", "handbookPanel.tsx");
  assert.match(feature, /HANDBOOK_PANEL_ID = "handbook"/);
  assert.match(feature, /slot: "side"/);
  // A panel this tall must open at the top of the side column: every built-in entry has a higher order.
  const order = Number(/slot: "side", order: ([\d.]+)/.exec(feature)?.[1]);
  const features = readdirSync(join(SRC, "features")).filter((name) => name.endsWith(".tsx") && name !== "handbookPanel.tsx");
  const others = features.flatMap((name) => [...read("features", name).matchAll(/slot: "side", order: ([\d.]+)/g)].map((m) => Number(m[1])));
  assert.ok(others.length >= 11 && others.every((o) => o > order), `order ${order} comes before ${Math.min(...others)}`);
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

test("the panel is a named region with real headings, a labelled search and a live result line", () => {
  const panel = read("ui", "HandbookPanel.tsx");
  assert.match(panel, /import "\.\/HandbookPanel\.css";/);
  assert.match(panel, /<section className="panel handbook" aria-labelledby=\{titleId\}/);
  // A side panel like its neighbours: not a modal dialog, no focus trap, walking stays active.
  assert.doesNotMatch(panel, /aria-modal|role="dialog"|key !== "Tab"/);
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

test("focus moves in on open, Esc closes it, and Esc in the search field clears the search first", () => {
  const panel = read("ui", "HandbookPanel.tsx");
  assert.match(panel, /title\.current\?\.focus\(/);
  assert.match(panel, /useEscapeLayer\(true, onClose\)/);
  // The shell ignores keys typed in a field (input/keys.ts isTypingTarget), so the field handles its own Esc.
  assert.match(panel, /e\.key !== "Escape"/);
  assert.match(panel, /if \(query === ""\) onClose\(\);\s*else setQuery\(""\);/);
});

test("the styles keep focus visible, text wrapping and the panel in the side column's flow", () => {
  assert.ok(existsSync(join(SRC, "ui", "HandbookPanel.css")));
  const css = read("ui", "HandbookPanel.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /:focus-visible/);
  assert.match(css, /outline:\s*2px solid/);
  assert.match(css, /overflow-wrap:\s*anywhere/);
  assert.match(css, /overflow-y:\s*auto/);
  assert.match(css, /overscroll-behavior:\s*contain/);
  // It scrolls inside itself, as the District guide does, and is never pinned over the page.
  assert.match(css, /max-height:\s*min\(72dvh, calc\(100dvh - \d+px\)\)/);
  assert.doesNotMatch(css, /position:\s*(fixed|absolute)/);
  assert.match(read("styles.css"), /\.panel\.guide \{\s*max-height: min\(72dvh, calc\(100dvh - 200px\)\);\s*overflow-y: auto;/, "the guide's rule this one follows");
  // On a phone the side column is a sheet between the Menu button and the chat field, which scrolls inside itself.
  const styles = read("styles.css");
  const sheet = /@media \(max-width: 900px\), \(pointer: coarse\) \{[\s\S]*?\n\}\n/.exec(styles)?.[0] ?? "";
  const side = /\n  \.app__side \{([^}]*)\}/.exec(sheet)?.[1] ?? "";
  // The sheet's box is named once (the plaque, the guide's card, the name chip and the compass strip read the same names).
  assert.match(side, /top: var\(--sheet-top\);\s*bottom: var\(--sheet-bottom\);/);
  const named = /\n:root \{([^}]*--sheet-top[^}]*)\}/.exec(styles)?.[1] ?? "";
  assert.match(named, /--menu-top: calc\(env\(safe-area-inset-top, 0px\) \+ 108px\);\s*--menu-height: 44px;/, "the Menu button sits under the badge");
  assert.match(named, /--sheet-top: calc\(var\(--menu-top\) \+ var\(--menu-height\)\);/, "from under the Menu button");
  assert.match(named, /--sheet-bottom: calc\(max\(16px, env\(safe-area-inset-bottom\)\) \+ 3 \* 48px \+ 2 \* 6px \+ 8px \+ 34px\);/, "to above the pad and the chat field");
  assert.match(styles, /@media \(max-width: 375px\) \{\s*:root \{\s*--menu-top: calc\(env\(safe-area-inset-top, 0px\) \+ 158px\);/, "one chip lower where the badge stacks");
  assert.match(sheet, /\.app__side > \.app__menu \{\s*position: fixed;\s*top: var\(--menu-top\);/);
  assert.match(side, /max-height: none;/, "top and bottom set its height");
  // The column scrolls at every width (on a desktop it stops above the badge in the corner), and its rows keep their size.
  const column = /^\.app__side \{([^}]*)\}/m.exec(styles)?.[1] ?? "";
  assert.match(column, /max-height: calc\(100dvh - 64px - var\(--side-foot\)\);/);
  assert.match(column, /overflow-y: auto;\s*overscroll-behavior: contain;/);
  assert.match(styles, /^\.app__side > \* \{\s*flex-shrink: 0;/m);
  assert.doesNotMatch(styles, /\.app__side \{[^}]*bottom: 16px;/, "the column no longer hangs from the bottom");
  // The panel is no taller than the sheet. Its own height rule has two classes and loads later, so the sheet names it by three.
  assert.match(sheet, /\.app__side > \.panel\.handbook,?[^{]*\{\s*max-height: 100%;/);
  assert.match(css, /^\.handbook\.panel \{/m);
  // It is the sheet's first row and takes the sheet's width: nothing reorders it, lifts it or sizes it under a width of its own.
  assert.doesNotMatch(css, /\border:|align-self|margin-bottom|max-height:\s*max\(/);
  assert.doesNotMatch(css, /@media \(max-width/);
  // A short screen leaves the sheet less height than the pinned rows take: there they scroll with the text, and a jump allows for it.
  assert.match(css, /\.handbook__top \{[^}]*position: sticky;/);
  assert.match(css, /@media \(max-height: 600px\) \{\s*\.handbook__top \{\s*position: static;\s*\}\s*\}/);
  assert.match(read("ui", "HandbookPanel.tsx"), /getComputedStyle\(top\.current\)\.position === "sticky" \? top\.current\.offsetHeight : JUMP_GAP_PX/);
  // In-world labels cannot lie over the panel: they all sit in one layer, a stacking context at z-index 0 that takes
  // no pointer and comes before the HUD in the page. So the panel needs no z-index above theirs, and sets none.
  const labelTop = Number(/DEFAULT_Z_RANGE[^=]*= Object\.freeze\(\[(\d+), 0\]\)/.exec(read("scene", "WorldLabel.tsx"))?.[1]);
  assert.ok(labelTop > 1000, `WorldLabel's top z-index was read: ${labelTop}`);
  const label = read("scene", "WorldLabel.tsx");
  assert.match(label, /layer\.style\.cssText = LABEL_LAYER_CSS;/);
  assert.match(label, /const layer = labelLayerOf\(target\);\s+layer\.appendChild\(el\);/);
  const layerCss = /LABEL_LAYER_CSS = "([^"]+)"/.exec(read("scene", "labelPlacement.ts"))?.[1] ?? "";
  for (const declaration of ["position:absolute", "z-index:0", "pointer-events:none"]) assert.ok(layerCss.split(";").includes(declaration), `the label layer has ${declaration}`);
  const zIndexes = [...css.matchAll(/z-index:\s*(\d+);/g)].map((m) => Number(m[1]));
  assert.deepEqual(zIndexes, [1], "only the pinned top row is raised, inside the panel");
  assert.match(css, /^\.handbook\.panel \{[^}]*isolation: isolate;/m, "and that z-index stays inside the panel");
  assert.doesNotMatch(css, /animation|transition/, "nothing moves, so reduced motion needs no rule");
});
