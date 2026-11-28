/**
 * What an access level (GET /me, server/src/entitlement.mjs) lets the client
 * offer. The server re-checks every request; these only decide what to show
 * and which calls are worth making.
 */

type Level = string | null | undefined;

/** Completed accounts (browse) and subscribers (build) may step inside businesses. */
export const canEnterBusinesses = (level: Level): boolean => level === "browse" || level === "build";

/** A signed-up explorer finishes the profile to reach browse. */
export const needsProfile = (level: Level): boolean => level === "explore";

/** POST /merchants/provision requires build; anyone else would only collect a 403. */
export const canProvisionHouse = (level: Level): boolean => level === "build";
