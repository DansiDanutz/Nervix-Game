import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level guards for explorer firsts: .tsx cannot run under node --test. The rules are tested in
// world/explorerFirsts.test.ts and world/explorerFirstsWatch.test.ts, the behaviour in
// app/e2e/explorer-firsts.spec.ts.
const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");
/** The declarations of a top-level CSS rule (one that starts its line), by its exact selector. */
const rule = (css: string, selector: string) =>
  new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "m").exec(css)?.[1] ?? "";

test("the shell watches for firsts only once the player has entered, and tells the watch when they explore", () => {
  const app = read("App.tsx");
  assert.match(app, /useExplorerFirstWatch\(\{ entered, exploring \}\);/);
  assert.match(app, /\{entered && <ExplorerFirstToast \/>\}/);
  const watch = read("shell", "useExplorerFirstWatch.ts");
  assert.match(watch, /if \(!entered\) return undefined;/);
  for (const store of ["townMapOpen", "postcardStore", "walksStore", "placeStore", "emoteStore", "chatStore"]) {
    assert.match(watch, new RegExp(`watchStore\\([^\\n]*${store}\\.subscribe`), store);
  }
  assert.match(watch, /doorFirst\(was, is, exploringNow\.current\)/);
});

test("the notice board records its first when it opens, beside marking the notice read", () => {
  const board = read("ui", "NoticeBoardPanel.tsx");
  assert.match(board, /useEffect\(\(\) => markNoticeRead\(\), \[\]\);\n\s+useEffect\(\(\) => recordExplorerFirst\("notices"\), \[\]\);/);
});

test("the wish is a first only when one is made: not when the card opens, nor when it shows today's kept wish", () => {
  const hook = read("ui", "useFountainWish.ts");
  assert.match(hook, /import \{ recordExplorerFirst \} from "\.\.\/shell\/explorerFirstsStore";/);
  assert.equal((hook.match(/recordExplorerFirst\(/g) ?? []).length, 1, "one call");
  // After the model has made a new record, beside its storing and its announcement; a wish already made today returns before it.
  assert.match(hook, /if \(next === record\) return;\n\s+storeRecord\(next\);\n\s+setRecord\(next\);\n\s+announcer\.announce\([^\n]+\);\n\s+recordExplorerFirst\("wish"\);\n\s+\}, \[record\]\);/);
});

test("no first is hooked into the handbook, plaques, landmarks, townsfolk, the guide or the journal", () => {
  const untouched = [
    ["ui", "handbookContent.ts"], ["ui", "handbookModel.ts"], ["ui", "HandbookPanel.tsx"], ["features", "handbookPanel.tsx"],
    ["ui", "LandmarkPlaque.tsx"], ["ui", "FountainWish.tsx"], ["ui", "JournalNotice.tsx"],
    ["ui", "JournalPanel.tsx"], ["world", "journal.ts"], ["world", "plaques.ts"], ["world", "landmarks.ts"],
    ["shell", "useGuidePointer.ts"], ["shell", "usePlaque.ts"],
  ];
  for (const file of untouched) {
    if (!existsSync(join(SRC, ...file))) continue;
    assert.doesNotMatch(read(...file), /explorerFirst|ExplorerFirst/, file.join("/"));
  }
});

test("only the shell's store touches the browser's storage, and every touch is guarded", () => {
  const store = read("shell", "explorerFirstsStore.ts");
  assert.match(store, /FIRSTS_STORAGE_KEY/);
  assert.equal((store.match(/\btry \{/g) ?? []).length, 3, "the accessor, the read and the write");
  assert.match(store, /window\.addEventListener\("storage"/);
  for (const file of [["ui", "ExplorerFirstsPanel.tsx"], ["ui", "ExplorerFirstToast.tsx"], ["shell", "useExplorerFirstWatch.ts"], ["features", "explorerFirstsPanel.tsx"]]) {
    assert.doesNotMatch(read(...file), /localStorage|sessionStorage|indexedDB/, file.join("/"));
  }
});

test("a keepsake grants nothing: no quest, seal, server call, dialog or console noise", () => {
  const files = [
    ["shell", "explorerFirstsStore.ts"], ["shell", "useExplorerFirstWatch.ts"], ["ui", "ExplorerFirstsPanel.tsx"],
    ["ui", "ExplorerFirstToast.tsx"], ["features", "explorerFirstsPanel.tsx"], ["world", "explorerFirsts.ts"], ["world", "explorerFirstsWatch.ts"],
  ];
  for (const file of files) {
    const source = read(...file);
    assert.doesNotMatch(source, /collectSeal|api\.|setQuest|fetch\(|\balert\(|\bconfirm\(|console\./, file.join("/"));
  }
});

test("the panel has real headings, a named close button, and takes focus and gives it back", () => {
  const panel = read("ui", "ExplorerFirstsPanel.tsx");
  assert.match(panel, /import "\.\/ExplorerFirstsPanel\.css";/);
  assert.match(panel, /<section className="panel explorer-firsts" aria-labelledby=\{headingId\}/);
  assert.match(panel, /<h2 id=\{headingId\} ref=\{heading\} tabIndex=\{-1\}/);
  assert.match(panel, /<h3 className="explorer-firsts__name">\{entry\.title\}<\/h3>/);
  assert.match(panel, /aria-label=\{FIRSTS_COPY\.close\}/);
  assert.match(panel, /heading\.current\?\.focus\(\)/);
  assert.match(panel, /returnRef\.current\?\.\(\)\?\.focus\(\)/);
  assert.match(panel, /useEscapeLayer\(true, onClose\)/);
  assert.match(panel, /<time dateTime=\{entry\.at\}>/);
  assert.match(panel, /data-testid="explorer-firsts-count"/);
  assert.match(panel, /<div className="explorer-firsts__scroll" tabIndex=\{0\} role="group" aria-label=\{FIRSTS_COPY\.list\}>/);
  assert.match(panel, /<ol className="explorer-firsts__list" role="list">/);
});

test("a locked row shows only its hint: no title or line to spoil", () => {
  const panel = read("ui", "ExplorerFirstsPanel.tsx");
  const locked = /if \(!entry\.found\) \{([\s\S]*?)\n  \}/.exec(panel)?.[1] ?? "";
  assert.match(locked, /entry\.hint/);
  assert.match(locked, /FIRSTS_COPY\.notFound/);
  assert.doesNotMatch(locked, /entry\.title|entry\.line|EXPLORER_FIRSTS/);
});

test("the panel keeps to its own styles: never taller than the window, nor than the phone's sheet", () => {
  const css = read("ui", "ExplorerFirstsPanel.css");
  assert.match(rule(css, ".panel.explorer-firsts"), /max-height:\s*min\(72dvh, calc\(100dvh - 370px\)\)/);
  assert.match(rule(css, ".explorer-firsts__scroll"), /overflow-y:\s*auto/);
  assert.match(rule(css, ".explorer-firsts__scroll"), /min-height:\s*0/);
  assert.match(css, /@media \(max-width: 900px\), \(pointer: coarse\) \{\s*\.app__side > \.panel\.explorer-firsts \{\s*max-height: 100%;/);
  assert.match(read("ui", "ExplorerFirstsPanel.tsx"), /panel\.current\?\.scrollIntoView\(\{ block: "nearest" \}\)/);
  // Shared selectors (the panel shell, the side column, the chat, the journal notice, the compass) are left alone.
  const selectors = [...css.matchAll(/^\s*([^@/\s][^{\n]*)\{/gm)].map((m) => m[1]);
  assert.ok(selectors.length > 5);
  for (const selector of selectors) assert.match(selector, /explorer-first/, `${selector}: its own classes only`);
  assert.doesNotMatch(css, /^\s*(?:min-)?width:\s*\d{3,}px/m, "no fixed width that a 320 px screen could not hold");
  // Nothing shared was edited to make room for it.
  assert.doesNotMatch(read("styles.css"), /explorer-first/);
});

test("the toast is real text in a polite live region that is always in the page and draws nothing itself", () => {
  const toast = read("ui", "ExplorerFirstToast.tsx");
  assert.match(toast, /import "\.\/ExplorerFirstToast\.css";/);
  assert.match(toast, /<div className="explorer-first-toast" aria-live="polite"/);
  assert.doesNotMatch(toast, /role="status"|role="alert"|aria-hidden|dangerouslySetInnerHTML|announcer/);
  assert.match(toast, /firstToastText\(/);
  const css = read("ui", "ExplorerFirstToast.css");
  assert.doesNotMatch(rule(css, ".explorer-first-toast"), /background|padding|border|box-shadow/);
  assert.match(rule(css, ".explorer-first-toast"), /pointer-events:\s*none/);
  assert.match(rule(css, ".explorer-first-toast__text"), /background/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^@]*animation: none;/);
});

test("the toast sits under the compass strip at the strip's own depth, one 40px row on the narrowest phones", () => {
  const css = read("ui", "ExplorerFirstToast.css");
  const own = rule(css, ".explorer-first-toast");
  assert.match(own, /--first-compass-depth: 63px;/);
  assert.match(own, /--first-under-compass: calc\(var\(--menu-top, 108px\) \+ var\(--menu-height, 44px\) \+ 8px \+ var\(--first-compass-depth\) \+ 8px\);/);
  assert.match(own, /top: max\(45%, var\(--first-under-compass\)\);/);
  assert.match(own, /z-index: 22;/);
  assert.match(css, /@media \(max-width: 375px\) \{\n  \.explorer-first-toast \{\n    --first-compass-depth: 40px;/);
  // The strip is that depth there: its 40px band, with the destination line beside it in the same row.
  const compass = read("ui", "CompassStrip.css");
  assert.match(rule(compass, ".compass__band"), /height: 40px;/);
  assert.match(compass, /@media \(max-width: 375px\) \{\n  \.compass \{\n    flex-direction: row;/);
});

test("Explorer firsts is a side-panel feature in the menu for everyone who has entered", () => {
  const feature = read("features", "explorerFirstsPanel.tsx");
  assert.match(feature, /EXPLORER_FIRSTS_PANEL_ID = "explorer-firsts"/);
  assert.match(feature, /slot: "side", order: 14/);
  assert.match(feature, /entered && <ExplorerFirstsMenuEntry/);
  assert.match(feature, /<ExplorerFirstsPanel\b/);
  assert.match(feature, /aria-expanded=\{false\}/);
  assert.doesNotMatch(feature, /session/, "kept in the browser: the entry does not depend on signing in");
  assert.doesNotMatch(feature, /useEffect\([^)]*setOpen/, "no effect opens the panel");
  const side = read("features", "sidePanels.tsx");
  assert.match(side, /import \{ explorerFirstsPanel \} from "\.\/explorerFirstsPanel";/);
  assert.match(side, /register\(\w+, explorerFirstsPanel\)/);
});
