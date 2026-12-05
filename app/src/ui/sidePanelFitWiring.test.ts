// Run from app/: node --test src/ui/sidePanelFitWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level guards for side panels on a phone's side sheet: .tsx cannot run under node --test.
// The rule is tested in ui/sidePanelScroll.test.ts and the behaviour in app/e2e/phone-polish.spec.ts.
const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");

/** The panels with a Close row at their foot, by source file and the class on their section. */
const FOOTED = Object.freeze([
  ["ui/AvatarPicker.tsx", "avatar-picker"],
  ["ui/PrivacySettings.tsx", "privacy-settings"],
  ["ui/ControlSettings.tsx", "control-settings"],
  ["ui/MembershipPanel.tsx", "membership"],
  ["ui/PassportPanel.tsx", "passport"],
  ["features/deedWizard/DeedWizard.tsx", "deed"],
] as const);

test("each footed panel keeps itself whole in the side column, and its Close row is its last row", () => {
  for (const [file, name] of FOOTED) {
    const source = read(file);
    assert.match(source, /import \{ useKeepInColumn \} from "(\.\/|\.\.\/\.\.\/ui\/)useKeepInColumn";/, file);
    assert.match(source, /const root = useRef<HTMLElement>\(null\);\n\s*useKeepInColumn\(root\);/, file);
    assert.match(source, new RegExp(`<section ref=\\{root\\} className="panel ${name}"`), file);
    // The last row is the one with Close in it: the sheet's CSS keeps that row in view.
    assert.match(source, /<div className="panel__row">[\s\S]*>Close<\/button>\}?\s*<\/div>\s*<\/section>/, file);
  }
});

test("the hook scrolls the side column only, by the pure rule, again when the panel changes size", () => {
  const hook = read("ui/useKeepInColumn.ts");
  assert.match(hook, /el\?\.closest<HTMLElement>\(COLUMN\)/);
  assert.match(hook, /const COLUMN = "\.app__side";/);
  assert.match(hook, /scrollToShow\(\{ top, bottom \}, \{ top: own\.top, bottom: own\.bottom \}\)/);
  assert.match(hook, /column\.scrollTop \+= by;/);
  assert.match(hook, /new ResizeObserver\(bring\)/);
  assert.doesNotMatch(hook, /scrollIntoView/, "scrollIntoView would move the page around the column too");
});

test("on the phone's side sheet the footed panels are no taller than the sheet and keep their Close row in view", () => {
  const css = read("styles.css");
  const phone = css.slice(css.indexOf("@media (max-width: 900px), (pointer: coarse) {\n  .app__side {"));
  const list = /((?:  \.app__side > [^\n]+,\n)+  \.app__side > [^\n]+) \{\n    max-height: 100%;\n  \}/.exec(phone)?.[1] ?? "";
  for (const [, name] of FOOTED) assert.match(list, new RegExp(`\\.app__side > (\\.panel)?\\.${name}[,\\n]|\\.app__side > (\\.panel)?\\.${name}$`), name);
  const footed = ".app__side > .panel:is(.avatar-picker, .privacy-settings, .control-settings, .membership, .passport, .deed)";
  const block = (selector: string) => new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`).exec(phone)?.[1] ?? "";
  assert.match(block(footed), /overflow-y: auto;\s*overscroll-behavior: contain;/);
  assert.match(block(`${footed} > *`), /flex-shrink: 0;/);
  assert.match(block(`${footed} > .panel__row:last-child`), /position: sticky;\s*bottom: -12px;/);
  assert.match(block(`${footed} > .panel__row:last-child`), /background: #fff;/, "what scrolls under the row does not show through it");
  // The Handbook, the Journal, the notice board and the town map are left as they were.
  assert.doesNotMatch(footed, /handbook|journal|notices|townmap/);
});
