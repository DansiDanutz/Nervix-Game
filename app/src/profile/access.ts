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

/**
 * The small "Choose your name" chip that offers the profile card to an explorer.
 * It never shows in the arrival shot (the first untouched frame stays clean,
 * AGENTS.md): only once the player has walked off the spawn, and never beside the open card.
 */
export const showsNameChip = ({ needsName, arrivalShotOver, cardOpen }: Readonly<{
  needsName: boolean;
  arrivalShotOver: boolean;
  cardOpen: boolean;
}>): boolean => needsName && arrivalShotOver && !cardOpen;
