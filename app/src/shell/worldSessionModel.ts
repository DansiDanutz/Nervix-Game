/**
 * Pure session bootstrap helpers for useWorldSession.ts.
 * Kept free of React imports so Node unit tests verify signed-out deferral
 * and verified-session resume directly.
 */
import type { Me, QuestProgress, Session } from "../net/api";

export interface SessionClient {
  me: () => Promise<Me>;
  session: () => Promise<Session>;
  provision: (businessType?: string) => Promise<{ property: { id: string } | null }>;
  progress: (userId: string) => Promise<{ progress: QuestProgress }>;
  canProvision?: (level: string | null | undefined) => boolean;
}

export function sessionFromMe(me: Me | null): Session | null {
  if (!me || me.level === "signed_out") return null;
  return {
    userId: me.userId ?? "",
    displayName: me.displayName ?? "Traveler",
    role: me.level === "build" ? "merchant_owner" : "player",
    demo: true,
  };
}

/**
 * Signed-out landing boot: ONLY checks GET /api/me to restore an already
 * verified session. Never creates a guest/demo session or fetches guest
 * progress on the landing gate.
 */
export async function checkInitialSession(
  readMe: () => Promise<Me>,
): Promise<{ status: "connected" | "offline"; session: Session | null }> {
  try {
    const me = await readMe();
    return { status: "connected", session: sessionFromMe(me) };
  } catch {
    return { status: "offline", session: null };
  }
}

/**
 * Runs only once the player has entered the world: resolves the verified
 * session (falling back to POST /api/session only when no verified cookie is
 * active), provisions a merchant house for build subscribers, and loads quest
 * progress.
 */
export async function loadEnteredSession(
  client: SessionClient,
): Promise<{ session: Session; propertyId: string | null; quest: QuestProgress }> {
  const me = await client.me().catch(() => null);
  const session = sessionFromMe(me) ?? (await client.session());
  // Only subscribers (build) reserve a property; asking for anyone else only earns a 403.
  const mayProvision = client.canProvision ? client.canProvision(me?.level) : me?.level === "build";
  const property = mayProvision
    ? await client.provision("merchant").then((r) => r.property).catch(() => null)
    : null;
  const quest = (await client.progress(session.userId)).progress;
  return { session, propertyId: property?.id ?? null, quest };
}
