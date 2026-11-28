import { useCallback, useState } from "react";
import { api } from "../net/api";
import type { Place } from "../world/place";
import type { ProfileReason } from "../ui/ProfileCard";
import { needsProfile } from "./access";

/**
 * The open "Finish your profile" card: why it opened and the door to continue to.
 * The name field starts empty: an explorer has never chosen a name, and the one
 * stored at sign-up can be the email's local part, which must never become public (C9).
 */
export type ProfilePrompt = Readonly<{ reason: ProfileReason; next: Place | null }>;

const prompt = (reason: ProfileReason, next: Place | null): ProfilePrompt => Object.freeze({ reason, next });

/** When the profile card opens and what it continues to. */
export function useProfilePrompt() {
  const [current, setCurrent] = useState<ProfilePrompt | null>(null);

  /** Right after verification: an explorer is welcomed with the card. */
  const askAfterSignIn = useCallback(async () => {
    const me = await api.me().catch(() => null);
    if (me && needsProfile(me.level)) setCurrent(prompt("welcome", null));
  }, []);

  /** An explorer at a door: the card opens and remembers the door. */
  const askForDoor = useCallback((next: Place) => setCurrent(prompt("door", next)), []);

  const close = useCallback(() => setCurrent(null), []);
  return { prompt: current, askAfterSignIn, askForDoor, close };
}
