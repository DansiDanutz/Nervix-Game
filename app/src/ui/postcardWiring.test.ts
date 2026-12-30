// Run from app/: node --test src/ui/postcardWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level guards for W5 postcards (.tsx and the DOM cannot run under node --test).
// Behaviour, per renderer backend: app/e2e/postcards.spec.ts.
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
/** Source with comments removed, so a guard never passes or fails on prose. */
const code = (rel: string) => read(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const POSTCARD_SOURCES = ["ui/PostcardMode.tsx", "ui/postcardCapture.ts", "ui/postcardFrame.ts", "ui/usePostcardMode.ts", "features/postcardPanel.tsx", "world/postcard.ts"];

test("photo mode has two real, named buttons, a text caption and a status line", () => {
  const src = code("ui/PostcardMode.tsx");
  assert.match(src, /<button[^>]*type="button"[^>]*>\s*Save postcard\s*<\/button>/);
  assert.match(src, /<button[^>]*type="button"[^>]*>\s*Done\s*<\/button>/);
  assert.match(src, /role="status"/);
  assert.match(src, /data-testid="postcard-caption"[^>]*>\{caption\}</, "the caption is text, not a picture");
  assert.match(src, /import "\.\/PostcardMode\.css";/);
});

test("Esc leaves photo mode as an escape layer, and focus goes to Save and back", () => {
  const src = code("ui/PostcardMode.tsx");
  assert.match(src, /useEscapeLayer\(true, /);
  assert.match(src, /document\.activeElement/);
  assert.match(src, /\.focus\(/);
  assert.match(src, /isConnected/, "focus is only handed back to an element still on the page");
  assert.doesNotMatch(src, /\sdisabled=/, "a disabled Save would drop the focus it was given");
});

/** Each piece photo mode hides, with the file whose markup carries that class. */
const HIDDEN: readonly (readonly [string, string, RegExp])[] = [
  [".hud", "ui/Hud.tsx", /className="hud"/],
  [".hint-stack", "shell/HintStack.tsx", /className="hint-stack"/],
  // W6: the compass strip is part of the HUD a postcard must not show.
  [".compass", "ui/CompassStrip.tsx", /className="compass"/],
  // W4: a "new entry" notice is HUD too.
  [".journal-notice", "ui/JournalNotice.tsx", /className="journal-notice"/],
  [".player-chat", "ui/PlayerChat.tsx", /className="player-chat"/],
  // Emotes: the toggle and its row of four are HUD too (they also sit inside the chat, hidden above).
  [".emote-bar", "ui/EmoteBar.tsx", /className="emote-bar"/],
  [".app__side", "App.tsx", /className="app__side"/],
  [".repo-badge", "ui/RepoBadge.tsx", /className=\{`repo-badge /],
  [".catalog-overlay", "ui/InteriorCatalog.tsx", /className="catalog-overlay"/],
  [".house-site", "ui/HouseSiteWindow.tsx", /className="house-site"/],
  [".interior-panels", "ui/InteriorPanelHost.tsx", /className="interior-panels"/],
];

test("photo mode hides the HUD, hints, chat, side column and badge in CSS, by class names that exist", () => {
  const css = read("ui/PostcardMode.css");
  const rule = css.match(/((?:\.app\.is-postcard [^{]+,?\s*)+)\{\s*display:\s*none\s*!important;\s*\}/);
  assert.ok(rule, "one rule hides the pieces while .app.is-postcard is set");
  for (const [selector, file, markup] of HIDDEN) {
    assert.ok(rule[1].includes(`.app.is-postcard ${selector}`), `${selector} is hidden`);
    assert.match(read(file), markup, `${file} still renders ${selector}`);
  }
});

test("the caption on screen is the band the saved postcard carries: same paper, ink and face", () => {
  const css = read("ui/PostcardMode.css");
  const capture = code("ui/postcardCapture.ts");
  const paper = capture.match(/const PAPER = "(#[0-9a-f]{6})";/)?.[1];
  const ink = capture.match(/const INK = "(#[0-9a-f]{6})";/)?.[1];
  const family = capture.match(/const CAPTION_FAMILY = '([^']+)';/)?.[1];
  assert.ok(paper && ink && family);
  const caption = css.match(/\.postcard__caption\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.ok(caption.includes(`background: ${paper};`), "paper");
  assert.ok(caption.includes(`color: ${ink};`), "ink");
  assert.ok(caption.includes(family), "face");
});

test("the overlay never takes the pointer from the world, and motion is optional", () => {
  const css = read("ui/PostcardMode.css");
  assert.match(css, /\.postcard\s*\{[^}]*pointer-events:\s*none/, "walking and looking keep working");
  assert.match(css, /\.postcard__bar\s*\{[^}]*pointer-events:\s*auto/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)/);
  const outsideMotionQuery = css.replace(/@media \(prefers-reduced-motion: no-preference\)\s*\{[\s\S]*?\n\}/g, "");
  assert.doesNotMatch(outsideMotionQuery, /animation|transition/, "nothing moves unless the player allows motion");
});

test("a postcard never leaves the browser: no network API anywhere in the feature", () => {
  for (const rel of POSTCARD_SOURCES) {
    assert.doesNotMatch(code(rel), /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|net\/api|localStorage|sessionStorage/, rel);
  }
  const capture = code("ui/postcardCapture.ts");
  assert.match(capture, /URL\.createObjectURL\(/);
  assert.match(capture, /\.download = /);
  assert.match(capture, /URL\.revokeObjectURL\(/);
});

test("the capture reads the canvas in the draw's own task, through the fiber's after-effect", () => {
  const capture = code("ui/postcardCapture.ts");
  assert.match(capture, /import\("@react-three\/fiber"\)/);
  assert.match(capture, /addAfterEffect\(/);
  assert.match(capture, /invalidate\(/);
  assert.match(capture, /grabAfterDraw\(/);
  assert.match(capture, /isBlankPixels\(/);
  assert.doesNotMatch(capture, /preserveDrawingBuffer/);
});

test("three stays out of the first paint: nothing in the feature imports it statically", () => {
  for (const rel of POSTCARD_SOURCES) {
    assert.doesNotMatch(code(rel), /from "(three|@react-three\/[a-z]+)["/]/, rel);
  }
});

test("the menu entry is one registered side feature", () => {
  const panel = code("features/postcardPanel.tsx");
  assert.match(panel, /id: "postcard"/);
  assert.match(panel, /slot: "side"/);
  assert.match(panel, /Postcard \(P\)/);
  assert.match(panel, /entered/, "nothing is offered before the world is entered");
  const side = code("features/sidePanels.tsx");
  const importLine = 'import { postcardPanel } from "./postcardPanel";';
  assert.ok(side.includes(importLine));
  const uses = side.replace(importLine, "").match(/[^\n]*\bpostcardPanel\b[^\n]*/g) ?? [];
  assert.equal(uses.length, 1, "registered once");
  // One more argument to one more `register(...)`, as the file asks (the line's layout is free).
  assert.match(uses[0], /^\s*(\), )?postcardPanel[,)]/, "with one more register, as the file asks");
});

test("the shell only adds: the mode mounts while it is on, and nothing shows before P or the menu entry", () => {
  const app = code("App.tsx");
  assert.match(app, /usePostcardMode\(entered\)/);
  assert.match(app, /togglePostcard: photo\.toggle/);
  assert.match(app, /className=\{photo\.on \? "app is-postcard" : "app"\}/);
  assert.match(app, /\{photo\.on && <PostcardMode /);
  const hook = code("ui/usePostcardMode.ts");
  assert.match(hook, /if \(entered\)/, "P does nothing at the gate");
  assert.match(hook, /entered && isPostcardOn\(/);
});
