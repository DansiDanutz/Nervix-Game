import { useEffect, useState } from "react";
import { api } from "../net/api";

/** The access level GET /me reports when nobody is signed in (server/src/entitlement.mjs). */
const SIGNED_OUT_LEVEL = "signed_out";

/**
 * The id of the account that is signed in, as the server names it (GET /me), or null. The shell's
 * `session` cannot say: at the gate it still holds the visitor's guest id, and only a reload
 * replaces it. Asked again when the player enters and when the session changes; a failed or
 * signed-out answer is null, quietly.
 */
export function useSignedInUser(entered: boolean, sessionUserId: string | null): string | null {
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(() => {
    if (!entered) {
      setUserId(null);
      return;
    }
    let alive = true;
    const settle = (id: string | null) => {
      if (alive) setUserId(id);
    };
    api.me().then(
      (me) => settle(me.level !== SIGNED_OUT_LEVEL && typeof me.userId === "string" && me.userId !== "" ? me.userId : null),
      // Unreachable or refused: nobody is known to be signed in, so nothing is kept for anybody.
      () => settle(null),
    );
    return () => {
      alive = false;
    };
  }, [entered, sessionUserId]);
  return userId;
}
