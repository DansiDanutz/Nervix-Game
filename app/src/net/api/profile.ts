import type { Call } from "./http";

/** The caller's own profile (server/src/routes/me.mjs). Completing it raises explore to browse. */
export const profileEndpoints = (call: Call) => ({
  completeProfile: (displayName: string) => call<{ ok: boolean; level: string }>("/me/profile", { displayName }),
});
