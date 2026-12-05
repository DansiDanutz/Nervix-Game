import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");

test("AccessGate validates auth responses with authFlow helpers and never enters without verified sign-in", () => {
  const gate = read("ui", "AccessGate.tsx");
  assert.match(gate, /parseAuthChallenge\(res,\s*mode\)/);
  assert.match(gate, /parseAuthVerify\(res\)/);
  assert.match(gate, /authThrownMessage\(e,/);
  assert.doesNotMatch(gate, /if\s*\(\s*!res\.devCode\s*\)\s*\{\s*onEnter\(/s, "missing devCode must never bypass verification");
  assert.match(gate, /if\s*\(!outcome\.ok\)\s*\{[\s\S]*?return;\s*\}\s*onEnter\(\);/s, "onEnter runs only after parseAuthVerify succeeds");
  assert.match(gate, /challenge\.devCode \?/, "renders both demo devCode and emailed verification step");
  assert.match(gate, /We sent a 6-digit code/);
});

test("AuthPanel validates all auth responses, supports form Enter submit, and clears stale errors on mode switch", () => {
  const panel = read("ui", "AuthPanel.tsx");
  assert.match(panel, /parseAuthChallenge\(res,\s*mode\)/);
  assert.match(panel, /parseAuthVerify\(res\)/);
  assert.match(panel, /authThrownMessage\(e,/);
  assert.match(panel, /<form[\s\S]*?onSubmit=\{/);
  assert.match(panel, /type="submit"/);
  assert.match(panel, /if\s*\(!outcome\.ok\)\s*\{[\s\S]*?return;\s*\}\s*onSignedIn\(outcome\.session\);/s);
  assert.match(panel, /setMode\(mode === "login" \? "signup" : "login"\);\s*setError\(null\);/);
  assert.match(panel, /className="panel__error" role="alert"/);
});

test("App opens the in-game account panel from signed-out business doors and continues into pendingDoor on sign-in", () => {
  const app = read("App.tsx");
  const host = read("ui", "PanelHost.tsx");
  const sidePanels = read("features", "sidePanels.tsx");

  assert.match(app, /pendingDoorRef\s*=\s*useRef<Place \| null>\(null\)/);
  assert.match(app, /const \[menuCommand, setMenuCommand\] = useState<SideMenuCommand \| null>\(null\)/, "first untouched frame starts with no forced menu open");
  assert.match(app, /if \(needsProfile\(me\?\.level\)\) profile\.askForDoor\(next\);/);
  assert.match(app, /pendingDoorRef\.current = next;\s*setAuthError\(SIGN_IN_REQUIRED\);\s*openAccountPanel\(\);/);
  assert.match(app, /resolvePostSignInDoor\(me\?\.level,\s*pendingDoor\)/);
  assert.match(app, /data-testid="auth-required-notice"/);
  assert.match(app, /onClick=\{openAccountPanel\}/);
  assert.match(app, /<PanelHost registry=\{sidePanels\} ctx=\{shellCtx\} menuCommand=\{menuCommand\} \/>/);

  assert.match(host, /menuCommand\?:\s*SideMenuCommand \| null/);
  assert.match(host, /setMenuOpen\(menuCommand\.open\)/);
  assert.match(sidePanels, /!isOpen\("account"\)\s*&&\s*\(\s*<MenuButton/, "Menu -> Account stays reachable even when signed out");
});

test(".door-label disables text selection so clicking near the casino sign never highlights text", () => {
  const css = read("styles.css");
  const block = /\.door-label\s*\{([^}]*)\}/.exec(css);
  assert.ok(block, ".door-label rule exists");
  assert.match(block[1], /user-select:\s*none;/);
  assert.match(block[1], /-webkit-user-select:\s*none;/);
});
