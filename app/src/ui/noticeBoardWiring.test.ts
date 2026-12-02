import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level guards for the town notice board: .tsx cannot run under node --test.
// The rules are tested in world/noticeBoard.test.ts and the behaviour in app/e2e/notice-board.spec.ts.
const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");
const OWN_FILES = [["features", "noticeBoardPanel.tsx"], ["ui", "NoticeBoardPanel.tsx"], ["ui", "useNoticeRead.ts"], ["ui", "NoticeBoardPanel.css"], ["world", "noticeBoard.ts"]];

test("the notice board is one more registered side panel, labelled Notices", () => {
  const side = read("features", "sidePanels.tsx");
  assert.match(side, /import \{ noticeBoardPanel \} from "\.\/noticeBoardPanel"/);
  assert.match(side, /register\(\w+, noticeBoardPanel\)/);
  const feature = read("features", "noticeBoardPanel.tsx");
  assert.match(feature, /NOTICE_BOARD_PANEL_ID = "notices"/);
  // Under the journal (12) and above the orders (30): the other things a returning player reads.
  assert.match(feature, /slot: "side", order: 13,/);
  assert.match(feature, /className="app__account/, "the same menu button as every other entry");
  assert.match(feature, /\{NOTICE_COPY\.title\}/);
});

test("nothing shows until the player opens the menu: no entry behind the gate, no dot outside the menu", () => {
  const feature = read("features", "noticeBoardPanel.tsx");
  assert.match(feature, /entered && </, "no entry behind the gate");
  assert.match(feature, /if \(!isOpen\(NOTICE_BOARD_PANEL_ID\)\)/, "the panel is rendered only while open");
  assert.doesNotMatch(feature, /useEffect\(\(\) => \{?\s*setOpen/, "no effect opens it");
  // The dot is part of the menu entry, and the menu renders its entries only while it is open (ui/SideMenu.tsx).
  assert.match(read("ui", "SideMenu.tsx"), /\{open && children\}/);
  assert.match(feature, /unread && <span className="notice-dot"/);
  for (const file of ["SideMenu.tsx", "Hud.tsx", "PanelHost.tsx"]) assert.doesNotMatch(read("ui", file), /notice-dot|notices-unread|noticeBoard|useNoticeUnread/i, `${file} draws no dot`);
  // The styles apply to the panel and the dot only: nothing in them can paint on the first frame.
  const selectors = [...read("ui", "NoticeBoardPanel.css").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(^|[{}])\s*([^{}@]+)\{/g)].map((m) => m[2].trim());
  assert.ok(selectors.length > 5);
  for (const selector of selectors) {
    for (const part of selector.split(",")) assert.match(part.trim(), /^(\.panel)?\.(notices(__[a-z-]+)?|notice-dot)\b/, `selector ${part.trim()}`);
  }
});

test("the unread dot is remembered in the browser only, through the model's key and rule", () => {
  const hook = read("ui", "useNoticeRead.ts");
  assert.match(hook, /NOTICE_STORAGE_KEY/);
  assert.match(hook, /isUnread\(/);
  assert.match(hook, /readMark\(/);
  // Blocked site data must not break the menu: every storage call is guarded.
  assert.ok((hook.match(/try \{/g) ?? []).length >= 3, "the accessor, the read and the write are each guarded");
  assert.doesNotMatch(hook, /sessionStorage|indexedDB|document\.cookie|fetch\(|api\./, "nothing is sent anywhere");
  for (const file of [["features", "noticeBoardPanel.tsx"], ["ui", "NoticeBoardPanel.tsx"]]) {
    assert.doesNotMatch(read(...file), /localStorage|sessionStorage/, `${file.join("/")} goes through the hook`);
  }
  // Opening the panel is what marks today's notice read.
  assert.match(read("ui", "NoticeBoardPanel.tsx"), /useEffect\(\(\) => markNoticeRead\(/);
  assert.match(read("features", "noticeBoardPanel.tsx"), /useNoticeUnread\(/);
});

test("the dot is announced in words, not by colour alone", () => {
  const feature = read("features", "noticeBoardPanel.tsx");
  assert.match(feature, /aria-label=\{unread \? `\$\{NOTICE_COPY\.title\}, \$\{NOTICE_COPY\.unread\}` : undefined\}/);
  assert.match(feature, /<span className="notice-dot" aria-hidden="true"/);
});

test("the panel is a named region with real headings, and takes focus and gives it back", () => {
  const panel = read("ui", "NoticeBoardPanel.tsx");
  assert.match(panel, /import "\.\/NoticeBoardPanel\.css";/);
  assert.match(panel, /<section className="panel notices" aria-labelledby=\{headingId\}/);
  assert.doesNotMatch(panel, /aria-modal|role="dialog"/, "a side panel like its neighbours: walking stays active");
  assert.match(panel, /<h2 id=\{headingId\} ref=\{heading\} tabIndex=\{-1\}/);
  assert.ok((panel.match(/<h3 /g) ?? []).length >= 3, "each of the three parts has a heading");
  assert.match(panel, /aria-label="Close notices"/);
  assert.match(panel, /heading\.current\?\.focus\(/);
  assert.match(panel, /returnRef\.current\?\.\(\)\?\.focus\(\)/);
  assert.doesNotMatch(panel, /dangerouslySetInnerHTML/, "runtime names are rendered as text");
});

test("Esc closes it, and a board hidden by photo mode or a house never holds Esc", () => {
  const panel = read("ui", "NoticeBoardPanel.tsx");
  // No visibility of its own: it inherits the side menu's check (input/escapeVisibility.ts), which
  // reads whether the side column has layout. Photo mode and a house interior both hide that column.
  assert.match(panel, /useEscapeLayer\(true, onClose\);/);
  assert.match(read("ui", "SideMenu.tsx"), /<EscapeVisibility\.Provider value=\{isVisible\}>/);
  assert.match(read("ui", "PostcardMode.css"), /\.app\.is-postcard \.app__side,/);
  for (const file of [["features", "noticeBoardPanel.tsx"], ["ui", "NoticeBoardPanel.tsx"]]) {
    assert.doesNotMatch(read(...file), /addEventListener\(\s*"key/, "no global key listener");
  }
});

test("the board shows the model's notice, rows and errand, with nothing written twice", () => {
  const panel = read("ui", "NoticeBoardPanel.tsx");
  assert.match(panel, /noticeFor\(/);
  assert.match(panel, /openHouseRows\(\{ doors, position \}, HOUSE_TOOLS\)/);
  assert.match(panel, /errandLine\(quest, ERRAND_TOOLS\)/);
  assert.match(panel, /whereFrom/);
  for (const words of ["Today's notice", "Open houses", "Your errand", "No merchant house"]) {
    assert.ok(!panel.includes(words), `"${words}" comes from world/noticeBoard.ts`);
  }
});

test("the open houses are the directory's plaza doors, and the shell passes them with the player's position and quest", () => {
  const app = read("App.tsx");
  assert.match(app, /board: \{ doors: directory\.plazaDoors, loaded: directory\.houses !== null, atPlaza: place\.kind === "plaza", getPosition, quest \}/);
  const context = read("features", "panelContext.ts");
  assert.match(context, /board: BoardContext;/);
  const feature = read("features", "noticeBoardPanel.tsx");
  assert.match(feature, /board=\{board\}/);
});

test("no merchant, company or fixture is named in the board's own files", () => {
  for (const file of OWN_FILES) {
    const source = read(...file);
    assert.doesNotMatch(source, /open\s?players|test\s?builder|mer_\d|prop_|usr_/i, file.join("/"));
  }
});

test("the styles keep focus visible, text wrapping and the panel inside the window", () => {
  const css = read("ui", "NoticeBoardPanel.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /:focus-visible/);
  assert.match(css, /outline:\s*2px solid/);
  assert.match(css, /overflow-wrap:\s*anywhere/);
  assert.match(css, /overflow-y:\s*auto/);
  assert.match(css, /overscroll-behavior:\s*contain/);
  assert.match(css, /min-width:\s*0/);
  assert.doesNotMatch(css, /position:\s*(fixed|absolute)/, "it stays in the side column's flow");
  assert.doesNotMatch(css, /animation|transition/, "nothing moves, so reduced motion needs no rule");
  // In-world labels are one layer under the HUD that takes no pointer, so the board needs no stacking order.
  assert.match(read("scene", "labelPlacement.ts"), /LABEL_LAYER_CSS = "[^"]*z-index:0;pointer-events:none;/);
  assert.doesNotMatch(css, /z-index/);
  // On a phone the side column is a scrolling sheet (styles.css): the board is no taller than it, like the Journal.
  const sheet = /@media \(max-width: 900px\), \(pointer: coarse\) \{[\s\S]*?\n\}\n/.exec(read("styles.css"))?.[0] ?? "";
  assert.match(sheet, /\.app__side > \.panel\.notices,?[^{]*\{\s*max-height: 100%;/);
  // Nothing left of the column that hung from the bottom: no reordering, no height of its own under a width.
  assert.doesNotMatch(css, /\border:/);
  assert.doesNotMatch(css, /@media \(max-width: \d+px\)/);
});
