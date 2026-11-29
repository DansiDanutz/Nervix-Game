import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level guards for the M14-lite Business Passport panels (the .tsx files cannot run under node --test).
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");

test("the passport panel and the admin queue are registered side panels that never open by themselves", () => {
  const side = read("features", "sidePanels.tsx");
  assert.match(side, /import \{ passportPanel, passportQueuePanel \} from "\.\/passportPanel"/);
  assert.match(side, /membershipPanel, passportPanel, passportQueuePanel\]/);
  const feature = read("features", "passportPanel.tsx");
  assert.match(feature, /isOpen\(PASSPORT_PANEL_ID\) && \(?\s*<PassportPanel/);
  assert.match(feature, /onOpenMembership=\{\(\) => \{ setOpen\(PASSPORT_PANEL_ID, false\); setOpen\(MEMBERSHIP_PANEL_ID, true\); \}\}/,
    "a player with no merchant record is pointed to Membership, only on a click");
  assert.match(feature, /isOpen\(PASSPORT_QUEUE_ID\) && <PassportQueue/);
  assert.match(feature, /session\?\.role === "admin"/, "the queue button is shown to admins only (the server still checks)");
  assert.doesNotMatch(feature, /useEffect\([^)]*setOpen\(PASSPORT/, "no effect opens a panel");
  assert.match(feature, /button\.current\?\.focus\(\)/, "focus returns to the menu button on close");
});

test("both panels are labelled dialogs: focus moves in, Esc closes", () => {
  for (const file of ["PassportPanel.tsx", "PassportQueue.tsx"]) {
    const panel = read("ui", file);
    assert.match(panel, /role="dialog"/, file);
    assert.match(panel, /aria-labelledby=\{TITLE_ID\}/, file);
    assert.match(panel, /id=\{TITLE_ID\}/, file);
    assert.match(panel, /title\.current\?\.focus\(\)/, file);
    assert.match(panel, /useEscapeLayer\(true, onClose\)/, file);
    assert.match(panel, /role="alert"/, file);
  }
});

test("the client sends one part input (or, B4, the business name), or a reason and the reviewed version: never a status, verdict, decider or user id", () => {
  const client = read("net", "api", "passport.ts");
  const bodies = [...client.matchAll(/call<unknown>\((?:merchantPath|adminPath)\([^)]*\), (\{[^}]*\})\)/g)].map((m) => m[1]);
  assert.deepEqual(bodies, ["{ businessName }", "{ nervixpayMerchantId }", "{ origin }", "{ listingId }", "{}", "{ version }", "{ reason, version }"]);
  assert.doesNotMatch(client, /call<unknown>\([^)]*(status:|verdict|decidedBy|userId|parts:)/);
  for (const file of ["PassportPanel.tsx", "PassportQueue.tsx"]) {
    const panel = read("ui", file);
    assert.doesNotMatch(panel, /localStorage|sessionStorage/, `${file}: no passport state is cached in the browser`);
    assert.doesNotMatch(panel, /\bfetch\(/, `${file}: every call goes through the typed client`);
  }
});
