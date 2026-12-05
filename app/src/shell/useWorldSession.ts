import { useEffect, useState } from "react";
import { api, type QuestProgress, type Session } from "../net/api";
import { canProvisionHouse } from "../profile/access";
import { checkInitialSession, loadEnteredSession } from "./worldSessionModel";

export type ApiStatus = "connecting" | "connected" | "offline";

/**
 * Session resume on boot; guest/demo session creation, house provisioning and
 * quest progress wait until `entered` is true so signed-out landing visitors
 * do not fire POST /api/session or GET /api/progress?userId=guest_*.
 */
export function useWorldSession(entered: boolean, onResume: () => void) {
  const [session, setSession] = useState<Session | null>(null);
  const [propertyId, setPropertyId] = useState<string | null>(null);
  const [status, setStatus] = useState<ApiStatus>("connecting");
  const [quest, setQuest] = useState<QuestProgress | null>(null);

  useEffect(() => {
    let alive = true;
    // Resume an existing verified session; never enter on a client flag.
    void checkInitialSession(() => api.me()).then((res) => {
      if (!alive) return;
      setStatus(res.status);
      if (!res.session) return;
      setSession(res.session);
      onResume();
    });
    return () => {
      alive = false;
    };
    // Boot once; onResume is a stable state setter.
  }, []);

  useEffect(() => {
    if (!entered) return;
    let alive = true;
    (async () => {
      try {
        const loaded = await loadEnteredSession({
          me: () => api.me(),
          session: () => api.session(),
          provision: (businessType) => api.provision(businessType),
          progress: (userId) => api.progress(userId),
          canProvision: canProvisionHouse,
        });
        if (!alive) return;
        setSession(loaded.session);
        if (loaded.propertyId) setPropertyId(loaded.propertyId);
        setQuest(loaded.quest);
        setStatus("connected");
      } catch {
        if (alive) setStatus("offline");
      }
    })();
    return () => {
      alive = false;
    };
  }, [entered]);

  return { session, setSession, propertyId, status, quest, setQuest };
}
