import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level guards for the M3 Membership panel (the .tsx files cannot run under node --test).
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");

test("the Membership panel is registered in the side menu and never opens by itself", () => {
  const side = read("features", "sidePanels.tsx");
  assert.match(side, /import \{ membershipPanel \} from "\.\/membershipPanel"/);
  assert.match(side, /controlSettingsPanel, membershipPanel[,\]]/);
  const feature = read("features", "membershipPanel.tsx");
  // Rendered only while the player has opened it (PanelHost starts with every panel closed).
  assert.match(feature, /isOpen\(MEMBERSHIP_PANEL_ID\) && <MembershipPanel/);
  assert.doesNotMatch(feature, /setOpen\(MEMBERSHIP_PANEL_ID, true\)\s*[;)]\s*\}?\s*,\s*\[/, "no effect opens it");
  assert.match(feature, /button\.current\?\.focus\(\)/, "focus returns to the menu button on close");
});

test("the panel is a labelled dialog: focus moves in, Esc closes", () => {
  const panel = read("ui", "MembershipPanel.tsx");
  assert.match(panel, /role="dialog"/);
  assert.match(panel, /aria-labelledby=\{TITLE_ID\}/);
  assert.match(panel, /id=\{TITLE_ID\}/);
  assert.match(panel, /title\.current\?\.focus\(\)/);
  assert.match(panel, /useEscapeLayer\(true, onClose\)/);
});

test("the client sends a plan id only: no price, amount or user id leaves the browser", () => {
  const client = read("net", "api", "membership.ts");
  const bodies = [...client.matchAll(/call<unknown>\("[^"]+", (\{[^}]*\})/g)].map((m) => m[1]);
  assert.deepEqual(bodies, ["{ plan }", "{ plan }", "{ orderId }", "{}"]);
  assert.match(client, /"\/memberships\/demo\/pay", \{ orderId \}/);
  assert.doesNotMatch(client, /call<unknown>\([^)]*(price|amount|userId)/i);
  const panel = read("ui", "MembershipPanel.tsx");
  assert.doesNotMatch(panel, /payDemo\(/, "never reuses the goods payDemo route");
  assert.doesNotMatch(panel, /localStorage|sessionStorage/, "entitlements are never cached in the browser");
});
