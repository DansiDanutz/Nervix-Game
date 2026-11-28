import { useCallback, useState } from "react";
import { api } from "../net/api";
import type { Place } from "../world/place";
import type { ProfileReason } from "../ui/ProfileCard";
import { needsProfile } from "./access";
import { suggestedName } from "./displayName";

/** The open "Finish your profile" card: why it opened, the name to prefill, and the door to continue to. */
export type ProfilePrompt = Readonly<{ reason: ProfileReason; initialName: string; next: Place | null }>;

const prompt = (reason: ProfileReason, displayName: string | null, next: Place | null): ProfilePrompt =>
  Object.freeze({ reason, initialName: suggestedName(displayName), next });

/** When the profile card opens and what it continues to. */
export function useProfilePrompt() {
  const [current, setCurrent] = useState<ProfilePrompt | null>(null);

  /** Right after verification: an explorer is welcomed with the card. */
  const askAfterSignIn = useCallback(async () => {
    const me = await api.me().catch(() => null);
    if (me && needsProfile(me.level)) setCurrent(prompt("welcome", me.displayName, null));
  }, []);

  /** An explorer at a door: the card opens and remembers the door. */
  const askForDoor = useCallback((next: Place, displayName: string | null) => setCurrent(prompt("door", displayName, next)), []);

  const close = useCallback(() => setCurrent(null), []);
  return { prompt: current, askAfterSignIn, askForDoor, close };
}
