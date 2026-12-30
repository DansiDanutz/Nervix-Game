// Run from app/: node --test src/ui/emotesWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level guards for emotes (.tsx, CSS and the DOM cannot run under node --test).
// Behaviour, with two players: app/e2e/emotes.spec.ts.
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
/** Source with comments removed, so a guard never passes or fails on prose. */
const code = (rel: string) => read(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const EMOTE_SOURCES = ["world/emotes.ts", "net/presenceEmote.ts", "net/presenceEmoteStore.ts", "ui/emoteBarModel.ts", "ui/EmoteBar.tsx", "world3d/ChatBubbles.tsx"];

test("the bar is one named toggle that opens a named group of four real buttons, one per emote in the list", () => {
  const bar = code("ui/EmoteBar.tsx");
  assert.match(bar, /import "\.\/EmoteBar\.css";/);
  assert.match(bar, /<button[^>]*type="button"[^>]*className="emote-bar__toggle"[^>]*aria-expanded=\{open\}[^>]*aria-controls=\{rowId\}/);
  assert.match(bar, /<div[^>]*className="emote-bar__row"[^>]*id=\{rowId\}[^>]*role="group"[^>]*aria-label="Emotes"[^>]*aria-describedby=\{hintId\}/);
  assert.match(bar, /\{EMOTES\.map\(\(e\) => \(/, "the buttons are the model's list, never a second one");
  assert.match(bar, /<button[^>]*type="button"[^>]*className="emote-bar__emote"[^>]*data-testid=\{`emote-\$\{e\.id\}`\}[^>]*aria-keyshortcuts=\{e\.key\}[^>]*disabled=\{!view\.enabled\}/);
  assert.match(bar, /<kbd className="emote-bar__key" aria-hidden="true">\{e\.key\}<\/kbd>\s*\{e\.label\}/, "the key is a hint; the accessible name is the label alone");
  assert.match(bar, /<p[^>]*id=\{hintId\}[^>]*>\{view\.hint\}<\/p>/);
});

test("a pick goes through the one store, and Esc closes the row before it leaves the place", () => {
  const bar = code("ui/EmoteBar.tsx");
  assert.match(bar, /emoteStore\.press\(/);
  assert.match(bar, /useEscapeLayer\(open, /);
  assert.match(bar, /emoteBarView\(/);
  assert.doesNotMatch(bar, /WebSocket|\.send\(|addEventListener\("keydown"/, "no socket and no second key handler: the shell keys own 1 to 4");
});

test("every emote control is at least 44 px, takes the pointer inside the click-through chat, and shows a focus ring", () => {
  const css = read("ui/EmoteBar.css");
  const sized = css.match(/\.emote-bar__toggle,\s*\.emote-bar__emote\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(sized, /min-width:\s*44px;/);
  assert.match(sized, /min-height:\s*44px;/);
  assert.match(sized, /pointer-events:\s*auto;/);
  assert.match(css, /\.emote-bar__toggle:focus-visible,\s*\.emote-bar__emote:focus-visible\s*\{[^}]*outline:/);
  assert.match(css, /\.emote-bar__row\s*\{[^}]*grid-template-columns:\s*repeat\(4, minmax\(44px, 1fr\)\)/, "four across, never narrower than a finger");
});

test("the key hint shows only where there is a keyboard and a fine pointer", () => {
  const css = read("ui/EmoteBar.css");
  assert.match(css, /\.emote-bar__key\s*\{[^}]*display:\s*none;/);
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)\s*\{\s*\.emote-bar__key\s*\{[^}]*display:\s*inline-block;/);
});

test("nothing in the bar moves: no animation or transition", () => {
  assert.doesNotMatch(read("ui/EmoteBar.css"), /animation|transition/);
});

test("the bar sits in the chat's own column: the toggle ends the input's row and the open row stacks over it", () => {
  const chat = code("ui/PlayerChat.tsx");
  assert.match(chat, /<div className="player-chat__row">[\s\S]*?<input[\s\S]*?\/>\}\s*\{children\}\s*<\/div>/);
  const chatCss = read("ui/PlayerChat.css");
  assert.match(chatCss, /\.player-chat__row\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;/);
  const css = read("ui/EmoteBar.css");
  assert.match(css, /\.emote-bar\s*\{[^}]*display:\s*contents;/, "the toggle and the row are items of the chat's row");
  assert.match(css, /\.emote-bar__row\s*\{[^}]*order:\s*-1;[^}]*flex:\s*0 0 100%;/, "the row takes a line of its own above the input, so the log moves up instead of being covered");
});

test("the shell only adds: the keys press the store, and the buttons wait until the player has started exploring", () => {
  const app = code("App.tsx");
  assert.match(app, /const pressEmoteKey = useEmoteKey\(entered\);/);
  assert.match(app, /emote: pressEmoteKey,/);
  assert.match(app, /\{exploring && !table\.locked && <EmoteBar \/>\}/, "never on the first untouched frame (AGENTS.md), never at a poker table");
  const store = code("net/presenceEmoteStore.ts");
  assert.match(store, /if \(entered && emote\) emoteStore\.press\(emote\.id\);/, "1 to 4 do nothing at the sign-in gate");
});

test("the caption is drawn by the world's one speech bubble, in italics, tagged for tests", () => {
  const scene = code("world3d/ChatBubbles.tsx");
  assert.match(scene, /<SpeechBubble name=\{anchor\.name\} text=\{anchor\.text\} data-testid="emote-bubble" data-emote=\{anchor\.emote \?\? ""\}/);
  assert.match(scene, /onePerPlayer\(useChatBubbles\(\), useEmoting\(\), BUBBLE_MS, /, "a player never has a chat bubble and an emote bubble at once");
  assert.equal(scene.match(/<SpeechBubble\b/g)?.length, 2, "chat and emotes; no third bubble");
  const css = read("world3d/ChatBubbles.css");
  assert.match(css, /\.chat-bubble\[data-emote\]\s*\{[^}]*font-style:\s*italic;/);
});

// The browser's synthetic voice is banned for every source at once, by ui/captionsOnly.test.ts.
test("emotes are captions only: no audio and no animation asset anywhere in the feature", () => {
  for (const rel of EMOTE_SOURCES) {
    assert.doesNotMatch(read(rel), /new Audio\(|AudioContext|<audio\b|\.mp3|\.ogg|\.wav|\.glb|AnimationMixer|AnimationClip/, rel);
  }
});

test("nothing about emotes is stored: memory only", () => {
  for (const rel of EMOTE_SOURCES) assert.doesNotMatch(code(rel), /localStorage|sessionStorage|indexedDB|document\.cookie/, rel);
});
