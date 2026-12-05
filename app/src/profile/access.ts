import type { Place } from "../world/place";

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

export type DoorAccessStep =
  | { action: "enter"; door: Place }
  | { action: "profile"; door: Place }
  | { action: "signin"; door: Place };

/** Decides whether a player can step through a door, needs a profile name first, or must sign in. */
export function resolveBusinessDoor(level: Level, door: Place): DoorAccessStep {
  if (door.kind === "plaza" || canEnterBusinesses(level)) return { action: "enter", door };
  if (needsProfile(level)) return { action: "profile", door };
  return { action: "signin", door };
}

/** Decides how to continue after in-game sign-in when a player was waiting to enter `pendingDoor`. */
export function resolvePostSignInDoor(level: Level, pendingDoor: Place | null): DoorAccessStep | { action: "stay" } {
  if (!pendingDoor) return { action: "stay" };
  return resolveBusinessDoor(level, pendingDoor);
}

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
