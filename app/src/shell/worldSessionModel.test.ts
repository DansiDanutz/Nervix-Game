import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Me, QuestProgress, Session } from "../net/api/index.ts";
import { checkInitialSession, loadEnteredSession, sessionFromMe, type SessionClient } from "./worldSessionModel.ts";

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

const emptyQuest: QuestProgress = { step: "start", seals: [], completed: false };

const makeMe = (overrides: Partial<Me> = {}): Me => ({
  userId: null,
  displayName: null,
  emailVerified: false,
  profileCompleted: false,
  level: "signed_out",
  subscription: { active: false, source: "none" },
  ...overrides,
});

test("signed-out landing boot checks /api/me only and never creates a guest session or fetches progress", async () => {
  let meCalls = 0;
  const result = await checkInitialSession(async () => {
    meCalls += 1;
    return makeMe({ level: "signed_out" });
  });
  assert.equal(meCalls, 1);
  assert.deepEqual(result, { status: "connected", session: null });
});

test("verified session on /api/me restores the user session with the right role", async () => {
  const explorer = await checkInitialSession(async () =>
    makeMe({ userId: "usr_1", displayName: "Mara", emailVerified: true, level: "explore" }),
  );
  assert.deepEqual(explorer, {
    status: "connected",
    session: { userId: "usr_1", displayName: "Mara", role: "player", demo: true },
  });

  const builder = sessionFromMe(
    makeMe({ userId: "usr_2", displayName: "Builder", emailVerified: true, profileCompleted: true, level: "build" }),
  );
  assert.equal(builder?.role, "merchant_owner");
});

test("network failure during initial /api/me check marks API offline cleanly", async () => {
  const result = await checkInitialSession(async () => {
    throw new TypeError("offline");
  });
  assert.deepEqual(result, { status: "offline", session: null });
});

test("loadEnteredSession uses the verified /api/me session without calling POST /api/session", async () => {
  const calls: string[] = [];
  const client: SessionClient = {
    me: async () => {
      calls.push("me");
      return makeMe({ userId: "usr_verified", displayName: "Ada", emailVerified: true, level: "explore" });
    },
    session: async () => {
      calls.push("session");
      return { userId: "guest_unused", displayName: "Traveler", role: "player", demo: true };
    },
    provision: async () => {
      calls.push("provision");
      return { property: { id: "prop_1" } };
    },
    progress: async (userId) => {
      calls.push(`progress:${userId}`);
      return { progress: emptyQuest };
    },
  };

  const loaded = await loadEnteredSession(client);
  assert.deepEqual(calls, ["me", "progress:usr_verified"]);
  assert.equal(loaded.session.userId, "usr_verified");
  assert.equal(loaded.propertyId, null);
});

test("loadEnteredSession provisions a house only for build subscribers and falls back to POST /api/session when unauthenticated", async () => {
  const buildCalls: string[] = [];
  const built = await loadEnteredSession({
    me: async () => makeMe({ userId: "usr_b", displayName: "Shop", emailVerified: true, profileCompleted: true, level: "build" }),
    session: async () => {
      buildCalls.push("session");
      return { userId: "guest_unused", displayName: "Traveler", role: "player", demo: true };
    },
    provision: async (t) => {
      buildCalls.push(`provision:${t}`);
      return { property: { id: "prop_9" } };
    },
    progress: async (u) => {
      buildCalls.push(`progress:${u}`);
      return { progress: emptyQuest };
    },
  });
  assert.deepEqual(buildCalls, ["provision:merchant", "progress:usr_b"]);
  assert.equal(built.propertyId, "prop_9");

  const guestCalls: string[] = [];
  const fallbackSession: Session = { userId: "guest_abc", displayName: "Traveler", role: "player", demo: true };
  const guest = await loadEnteredSession({
    me: async () => makeMe({ level: "signed_out" }),
    session: async () => {
      guestCalls.push("session");
      return fallbackSession;
    },
    provision: async () => {
      guestCalls.push("provision");
      return { property: { id: "prop_nope" } };
    },
    progress: async (u) => {
      guestCalls.push(`progress:${u}`);
      return { progress: emptyQuest };
    },
  });
  assert.deepEqual(guestCalls, ["session", "progress:guest_abc"]);
  assert.equal(guest.session.userId, "guest_abc");
  assert.equal(guest.propertyId, null);
});

test("useWorldSession defers POST /api/session and GET /api/progress until entered is true", () => {
  const hook = read("shell/useWorldSession.ts");
  const app = read("App.tsx");
  assert.match(hook, /export function useWorldSession\(entered: boolean, onResume: \(\) => void\)/);
  assert.match(hook, /useEffect\(\(\) => \{\s*if \(!entered\) return;[\s\S]*?loadEnteredSession\(/);
  assert.match(app, /useWorldSession\(entered,/);
});

test("signed-out landing defers presence WebSocket and GET /api/world/houses until entered", () => {
  const presence = read("net/presence.ts");
  const directory = read("world/useWorldDirectory.ts");
  const app = read("App.tsx");

  assert.match(presence, /enabled\?:\s*boolean/);
  assert.match(presence, /const \{ district, userId, enabled = true \} = options;/);
  assert.match(presence, /useEffect\(\(\) => \{\s*if \(!enabled\) \{[\s\S]*?return;\s*\}/);
  assert.match(presence, /\}, \[district, userId, enabled\]\);/);

  assert.match(directory, /export function useWorldDirectory\(layout: SliceLayout \| null, enabled = true\)/);
  assert.match(directory, /useEffect\(\(\) => \{\s*if \(!enabled\) return;/);
  assert.match(directory, /\}, \[version, enabled\]\);/);

  assert.match(app, /useWorldDirectory\(layout,\s*entered\)/);
  assert.match(app, /usePresence\(\{[^}]*?enabled:\s*entered\b/s);
});
