import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level guards for the traveller's journal (W4): .tsx cannot run under node --test.
// The rules are tested in world/journal.test.ts and the behaviour in app/e2e/journal.spec.ts.
const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");
/** The declarations of a top-level CSS rule (one that starts its line), by its exact selector. */
const rule = (css: string, selector: string) =>
  new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "m").exec(css)?.[1] ?? "";

test("the shell records the landmark the HUD prompts for, so nothing is recorded in the arrival shot", () => {
  const app = read("App.tsx");
  // `landmark` is null until the player explores (the spawn is itself a landmark); `nearby` is not.
  assert.match(app, /const landmark = place\.kind === "plaza" && exploring \? nearby : null;/);
  assert.match(app, /useJournal\(\{ session, entered, landmark \}\);/);
  assert.doesNotMatch(app, /useJournal\([^)]*nearby/);
  assert.match(app, /\{entered && place\.kind === "plaza" && <JournalNotice \/>\}/);
});

test("the hook reads and writes through the model, and a failure is quiet", () => {
  const hook = read("shell", "useJournal.ts");
  assert.match(hook, /landmarkToRecord\(/);
  assert.match(hook, /nextAttemptIn\(/);
  assert.match(hook, /failureReason\(/);
  assert.match(hook, /foundFrom\(/);
  assert.match(hook, /recordedFrom\(/);
  assert.match(hook, /journalStore\.dispatch\(/);
  // A keepsake never interrupts play: no dialog, no console noise, no announcement of a failure.
  assert.doesNotMatch(hook, /\balert\(|\bconfirm\(|console\.|announcer\./);
});

test("the journal is the server's: nothing is kept in the browser and nothing is granted from it", () => {
  for (const file of [["shell", "useJournal.ts"], ["ui", "JournalPanel.tsx"], ["ui", "JournalNotice.tsx"], ["world", "journal.ts"]]) {
    const source = read(...file);
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB/, file.join("/"));
    // T29: the journal is a keepsake; it never moves the quest or anything else on.
    assert.doesNotMatch(source, /collectSeal|api\.advance|api\.progress|setQuest/, file.join("/"));
  }
});

test("the notice is real text in a status region that is always in the page", () => {
  const notice = read("ui", "JournalNotice.tsx");
  assert.match(notice, /<div className="journal-notice" role="status" data-testid="journal-notice">/);
  assert.match(notice, /noticeText\(LANDMARKS, newest\)/);
  assert.doesNotMatch(notice, /aria-hidden|dangerouslySetInnerHTML/);
  // The region itself draws nothing: only the line inside it has a background.
  const css = read("ui", "JournalPanel.css");
  assert.doesNotMatch(rule(css, ".journal-notice"), /background|padding|border|box-shadow/);
  assert.match(rule(css, ".journal-notice"), /pointer-events:\s*none/);
  assert.match(rule(css, ".journal-notice__text"), /background/);
});

test("on a touch phone the notice keeps off the chat field, and what sat a row above it still does", () => {
  const touch = "@media (max-width: 999px) and (not ((hover: hover) and (pointer: fine))) {";
  const short = "@media (max-width: 999px) and (max-height: 600px) and (not ((hover: hover) and (pointer: fine))) {";
  const block = (css: string, media: string) => css.slice(css.indexOf(media)).split("\n}\n")[0];
  // The chat field sits on the pad at the notice's desktop height; the side sheet ends at the field's top.
  assert.match(read("ui", "PlayerChat.css"), /bottom: calc\(max\(16px, env\(safe-area-inset-bottom\)\) \+ 3 \* 48px \+ 2 \* 6px \+ 8px\);/);
  assert.match(read("styles.css"), /--sheet-bottom: calc\(max\(16px, env\(safe-area-inset-bottom\)\) \+ 3 \* 48px \+ 2 \* 6px \+ 8px \+ 34px\);/);
  const css = read("ui", "JournalPanel.css");
  assert.ok(css.includes(touch), "the notice has a touch rule");
  assert.match(block(css, touch), /\.journal-notice \{\s*bottom: calc\(var\(--sheet-bottom\) \+ 12px\);/);
  // The desktop slots are as they were.
  assert.match(rule(css, ".journal-notice"), /bottom: 180px;/);
  assert.match(css, /@media \(min-width: 1000px\) \{[^}]*\.journal-notice \{\s*bottom: 108px;/);
  // The pointer to the guide keeps at least a row (46px) above the notice, and over the head of an upright phone's figure, or on a short screen waits unseen while it shows.
  const pointer = read("ui", "GuidePointer.css");
  assert.match(pointer, /@media \(max-width: 999px\) and \(min-height: 601px\) and \(not \(\(hover: hover\) and \(pointer: fine\)\)\) \{\s*\.guide-pointer \{[^}]*bottom: max\(calc\(var\(--sheet-bottom\) \+ 12px \+ 46px\), 41dvh\);/);
  assert.match(block(pointer, short), /\.app:has\(\.journal-notice__text\) \.guide-pointer__text \{\s*opacity: 0;/);
  assert.doesNotMatch(block(pointer, short), /display: none|visibility/, "the line is still read out");
  // The town guide's card waits a row above the notice, upright and on a short screen.
  const card = read("ui", "TownGuideCard.css");
  assert.match(block(card, touch), /\.app:has\(\.journal-notice__text\) \.town-guide \{\s*bottom: calc\(var\(--sheet-bottom\) \+ 12px \+ 46px\);/);
  assert.match(block(card, short), /\.app:has\(\.journal-notice__text\) \.town-guide \{\s*bottom: calc\(var\(--sheet-bottom\) \+ 8px \+ 46px\);\s*max-height: calc\(100dvh - var\(--sheet-top\) - var\(--sheet-bottom\) - 16px - 46px\);/);
  // The short-screen rules come after the card's own short-screen rule, or that one would win.
  assert.ok(card.lastIndexOf(short) > card.indexOf("@media (max-width: 900px) and (max-height: 600px), (pointer: coarse) and (max-height: 600px) {"));
});

test("the panel has real headings, a named close button, and takes focus and gives it back", () => {
  const panel = read("ui", "JournalPanel.tsx");
  assert.match(panel, /import "\.\/JournalPanel\.css";/);
  assert.match(panel, /<section className="panel journal" aria-labelledby=\{headingId\}/);
  assert.match(panel, /<h2 id=\{headingId\} ref=\{heading\} tabIndex=\{-1\}/);
  assert.match(panel, /<h3 className="journal__name">\{entry\.name\}<\/h3>/);
  assert.match(panel, /aria-label="Close journal"/);
  assert.match(panel, /heading\.current\?\.focus\(\)/);
  assert.match(panel, /returnFocus/);
  assert.match(panel, /useEscapeLayer\(true, onClose\)/);
  assert.match(panel, /<time dateTime=\{entry\.foundAt\}>/);
});

test("the list scrolls inside the panel and can be scrolled from the keyboard", () => {
  const panel = read("ui", "JournalPanel.tsx");
  assert.match(panel, /<div className="journal__scroll" tabIndex=\{0\} role="group" aria-label="[^"]+">/);
  assert.ok(existsSync(join(SRC, "ui", "JournalPanel.css")));
  const css = read("ui", "JournalPanel.css");
  // Like the guide (.panel.guide in styles.css): never taller than the window.
  assert.match(rule(css, ".panel.journal"), /max-height:\s*min\(72dvh, calc\(100dvh - 290px\)\)/);
  assert.match(rule(css, ".journal__scroll"), /overflow-y:\s*auto/);
  assert.match(rule(css, ".journal__scroll"), /min-height:\s*0/);
  assert.match(rule(css, ".journal__row"), /overflow-wrap:\s*anywhere/);
  // On a phone the side column is a scrolling sheet (styles.css): the panel is no taller than it, and opens scrolled whole into it.
  const sheet = /@media \(max-width: 900px\), \(pointer: coarse\) \{[\s\S]*?\n\}\n/.exec(read("styles.css"))?.[0] ?? "";
  assert.match(sheet, /\.app__side > \.panel\.journal,?[^{]*\{\s*max-height: 100%;/);
  assert.match(panel, /panel\.current\?\.scrollIntoView\(\{ block: "nearest" \}\)/);
  // Nothing left of the column that hung from the bottom: no reordering, no height of its own under a width.
  assert.doesNotMatch(css, /\border:/);
  assert.doesNotMatch(css, /@media \(max-width: \d+px\)[^@]*\.panel\.journal/);
  assert.doesNotMatch(css, /^\s*(?:min-)?width:\s*\d{3,}px/m, "no fixed width that a 320 px screen could not hold");
});

test("an unfound landmark's row has no story to render", () => {
  const panel = read("ui", "JournalPanel.tsx");
  const unfound = /if \(!entry\.found\) \{([\s\S]*?)\n  \}/.exec(panel)?.[1] ?? "";
  assert.match(unfound, /JOURNAL_COPY\.notFound/);
  assert.match(unfound, /entry\.hint/);
  assert.doesNotMatch(unfound, /story/);
  assert.doesNotMatch(panel, /landmarkById|\.story\b(?<!entry\.story)/, "stories come only from a found entry");
});

test("the Journal is a side-panel feature in the menu for everyone who has entered", () => {
  const feature = read("features", "journalPanel.tsx");
  assert.match(feature, /JOURNAL_PANEL_ID = "journal"/);
  assert.match(feature, /slot: "side"/);
  assert.match(feature, />\s*Journal\s*<\/button>/);
  assert.match(feature, /<JournalPanel\b/);
  // A signed-out player opens it to read how a journal is kept: the entry does not depend on the session.
  assert.doesNotMatch(feature, /session/);
  const side = read("features", "sidePanels.tsx");
  assert.match(side, /import \{ journalPanel \} from "\.\/journalPanel";/);
  assert.match(side, /register\(\w+, journalPanel\)/);
});
