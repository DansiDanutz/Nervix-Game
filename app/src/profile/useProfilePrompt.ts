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

/**
 * When the profile card opens and what it continues to. Signing in never opens
 * it over the arrival view: it only marks the explorer as needing a name, and
 * the shell then offers the card through a small chip (access.ts showsNameChip).
 */
export function useProfilePrompt() {
  const [current, setCurrent] = useState<ProfilePrompt | null>(null);
  const [needsName, setNeedsName] = useState(false);

  /** Right after verification or on resume: remember whether this player still has to choose a name. */
  const checkAfterSignIn = useCallback(async () => {
    const me = await api.me().catch(() => null);
    setNeedsName(needsProfile(me?.level));
    return me;
  }, []);

  /** The chip: the explorer asked for the welcome card. */
  const askForName = useCallback(() => setCurrent(prompt("welcome", null)), []);

  /** An explorer at a door: the card opens and remembers the door. */
  const askForDoor = useCallback((next: Place) => setCurrent(prompt("door", next)), []);

  const close = useCallback(() => setCurrent(null), []);

  /** The name was saved: the card closes and the chip is gone for good. */
  const named = useCallback(() => {
    setCurrent(null);
    setNeedsName(false);
  }, []);

  return { prompt: current, needsName, checkAfterSignIn, askForName, askForDoor, close, named };
}
