// Run from app/: node --test src/ui/landmarkPlaqueWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Source-level guards (.tsx cannot run under node --test). Behaviour: app/e2e/landmark-plaques.spec.ts.
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
/** The declarations of one CSS rule, by its exact selector. */
const rule = (css: string, selector: string) => {
  const found = new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`).exec(css);
  assert.ok(found, `rule ${selector} present`);
  return found[1];
};

test("the plaque follows the landmark the HUD prompts for: never on the first untouched frame", () => {
  const app = read("App.tsx");
  // `landmark` is null until the player has walked off the spawn (AGENTS.md, the first untouched frame rule).
  assert.match(app, /const landmark = place\.kind === "plaza" && exploring \? nearby : null;/);
  assert.match(app, /const plaque = usePlaque\(\{ landmark, exploring, placeKind: place\.kind, seated: table\.locked, sealWaiting: questFlow\.canRecover, photoMode: photo\.on \}\);/);
  const hook = read("shell/usePlaque.ts");
  assert.match(hook, /plaqueOffer\(LANDMARKS, \{ exploring, placeKind, seated, nearbyId: landmark\?\.id \?\? null, sealWaiting, photoMode \}\)/);
  assert.match(hook, /nextOpenPlaque\(openId, offer\)/, "walking away closes it");
  assert.match(hook, /togglePlaque\(/);
});

test("F and the prompt's button do the same thing", () => {
  const app = read("App.tsx");
  assert.match(app, /canReadPlaque: plaque\.offer !== null, readPlaque: plaque\.toggle,/);
  assert.match(read("input/useShellKeys.ts"), /action === "read-plaque"\) k\.readPlaque\(\)/);
  assert.match(read("input/useShellKeys.ts"), /canCollectSeal: canRecoverSeal, seated, guideTalking: townGuide\.get\(\)\.talking, canReadPlaque \}/);
  assert.match(read("input/keys.ts"), /if \(key === "f"\) return !input\.repeat && input\.canReadPlaque \? only\("read-plaque"\) : NONE;/);
  const hud = read("ui/Hud.tsx");
  assert.match(hud, /<PlaquePrompt open=\{plaque\.open !== null\} onToggle=\{plaque\.toggle\} \/>/);
  assert.match(hud, /data-testid="landmark-prompt"/, "the landmark prompt keeps its name and its line");
  assert.match(hud, /\{plaque\.open && <PlaqueCard plaque=\{plaque\.open\} onClose=\{plaque\.close\} \/>\}/);
});

test("the prompt is a real button that says whether the plaque is open", () => {
  const ui = read("ui/LandmarkPlaque.tsx");
  assert.match(ui, /<button type="button" className="plaque-prompt" data-testid="plaque-prompt" aria-label=\{label\} aria-expanded=\{open\} aria-keyshortcuts=\{PLAQUE_KEY\} onClick=\{onToggle\}>/);
  assert.match(ui, /const label = plaquePromptLabel\(open\);/);
  assert.match(ui, /<span>\{verb\}<span className="plaque-prompt__rest">\{label\.slice\(verb\.length\)\}<\/span><\/span>/);
  assert.match(ui, /<kbd className="plaque-prompt__key" aria-hidden="true">\{PLAQUE_KEY\}<\/kbd>/);
});

test("the card is a labelled dialog: focus goes to its heading, Esc closes it before anything else", () => {
  const ui = read("ui/LandmarkPlaque.tsx");
  assert.match(ui, /<section className="plaque" role="dialog" aria-labelledby=\{headingId\} data-testid="plaque-card" data-landmark=\{plaque\.id\}>/);
  assert.match(ui, /<h2 id=\{headingId\} ref=\{heading\} tabIndex=\{-1\} className="plaque__name">\{plaque\.name\}<\/h2>/);
  assert.match(ui, /heading\.current\?\.focus\(\{ preventScroll: true \}\);/);
  assert.match(ui, /useEscapeLayer\(true, onClose\);/);
  assert.match(ui, /<button type="button" className="plaque__close" onClick=\{onClose\} aria-label="Close the plaque">Close<\/button>/);
  assert.match(ui, /plaque\.paragraphs\.map\(/);
  assert.doesNotMatch(ui, /aria-modal/, "walking stays active: it is not modal");
});

test("the card fits a 390 px phone, and looking around still works through it", () => {
  const css = read("ui/LandmarkPlaque.css");
  const card = rule(css, ".plaque");
  assert.match(card, /width: min\(360px, calc\(100vw - 32px\)\);/);
  assert.match(card, /max-height: calc\(100dvh - 32px\);/);
  assert.match(card, /overflow-y: auto;/);
  assert.match(card, /overflow-wrap: anywhere;/);
  assert.match(card, /pointer-events: none;/, "it covers the middle of the view: a drag on it still turns the camera");
  assert.match(rule(css, ".plaque__close"), /pointer-events: auto;/);
  assert.match(css, /@media \(max-height: 520px\) \{\n  \.plaque \{\n    pointer-events: auto;/, "too short for the whole card: it scrolls");
  assert.match(rule(css, ".plaque-prompt"), /pointer-events: auto;/);
  // The offer sits beside the prompt's lines, so the prompt is no taller and the journal notice above it stays clear.
  assert.match(rule(css, ".hud__prompt > .plaque-prompt"), /grid-column: 2;\n  grid-row: 1 \/ span 2;/);
  assert.match(css, /@media \(max-width: 480px\) \{\n  \.plaque-prompt__rest \{\n    display: none;/, "a phone shows the verb; the name stays whole");
});

test("photo mode hides the plaque with the rest of the HUD", () => {
  assert.match(read("ui/PostcardMode.css"), /\.app\.is-postcard \.hud,/);
  assert.match(read("ui/Hud.tsx"), /<div className="hud">/);
});

test("on a phone the card keeps to the side sheet's room and the offer is a finger's target", () => {
  const css = read("ui/LandmarkPlaque.css");
  const phone = /@media \(max-width: 900px\), \(pointer: coarse\) \{\n  \.plaque \{([^}]*)\}/.exec(css)?.[1] ?? "";
  // Under the Menu button, above the chat field and the pad: the same names the sheet is built from (styles.css).
  assert.match(phone, /top: calc\(var\(--sheet-top\) \+ 8px\);\s*bottom: calc\(var\(--sheet-bottom\) \+ 8px\);/);
  assert.match(phone, /left: max\(16px, calc\(var\(--sheet-left\) \+ 8px\)\);\s*right: max\(16px, calc\(var\(--sheet-right\) \+ 8px\)\);/);
  assert.match(phone, /max-height: calc\(100dvh - var\(--sheet-top\) - var\(--sheet-bottom\) - 16px\);/);
  assert.match(phone, /transform: none;[\s\S]*height: fit-content;[\s\S]*margin: auto;/, "centred in that room, not in the window");
  assert.match(read("styles.css"), /\n:root \{[^}]*--sheet-top:[^}]*--sheet-bottom:[^}]*--sheet-left: 0px;\s*--sheet-right: 0px;/);
  // Where the room is shorter than the card it scrolls, so it takes the pointer.
  assert.match(css, /@media \(max-width: 900px\) and \(max-height: 700px\), \(pointer: coarse\) and \(max-height: 700px\) \{\n  \.plaque \{\n    pointer-events: auto;/);
  assert.match(css, /\n  \.hud__prompt > \.plaque-prompt \{\n    min-height: 44px;/);
  // The touch prompt sits between the chat field and the pad's top row.
  assert.match(read("styles.css"), /@media \(max-width: 999px\) and \(not \(\(hover: hover\) and \(pointer: fine\)\)\) \{\n  \.hud__prompt \{\n    margin-bottom: 104px;/);
});

test("no easing under reduced motion", () => {
  const css = read("ui/LandmarkPlaque.css");
  assert.doesNotMatch(css, /transition|animation/);
});
