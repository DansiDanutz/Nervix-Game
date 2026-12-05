/**
 * Notices the player's explorer firsts in the town's own stores, so the places they happen need
 * no extra code: the map opening, photo mode and a postcard kept, a walking tour starting, a door
 * off the square, and the player's own emote or chat line as the room shows it back. The rules
 * are world/explorerFirstsWatch.ts. Two firsts are recorded where they happen instead: the notice
 * board when it opens (ui/NoticeBoardPanel.tsx) and a wish when one is made (ui/useFountainWish.ts).
 *
 * Nothing is watched before the player enters, and each store's value when the watch begins is
 * only its starting point: nothing is recorded or shown on arrival.
 */
import { useEffect, useRef } from "react";
import { chatStore } from "../net/presenceChatStore";
import { emoteStore } from "../net/presenceEmoteStore";
import { postcardStore } from "../ui/usePostcardMode";
import { doorFirst, mapFirst, newSelfEmote, postcardFirst, saidSomething, walkFirst, watchStore } from "../world/explorerFirstsWatch";
import { placeStore } from "../world/place";
import { townMapOpen } from "../world/townMap";
import { walksStore } from "../world/walkingTourStore";
import { recordExplorerFirst } from "./explorerFirstsStore";

interface WatchInput {
  entered: boolean;
  /** The player has walked off the spawn (App.tsx): until then a change of place is arriving, not a door. */
  exploring: boolean;
}

export function useExplorerFirstWatch({ entered, exploring }: WatchInput): void {
  const exploringNow = useRef(exploring);
  useEffect(() => {
    exploringNow.current = exploring;
  }, [exploring]);

  useEffect(() => {
    if (!entered) return undefined;
    const record = recordExplorerFirst;
    const stops = [
      watchStore(townMapOpen.get, townMapOpen.subscribe, mapFirst, record),
      watchStore(() => postcardStore.get().phase, postcardStore.subscribe, postcardFirst, record),
      watchStore(() => walksStore.get().active, walksStore.subscribe, walkFirst, record),
      watchStore(() => placeStore.get().kind, placeStore.subscribe, (was, is) => doorFirst(was, is, exploringNow.current), record),
      watchStore(() => emoteStore.get().emoting, emoteStore.subscribe, newSelfEmote, record),
      watchStore(() => chatStore.get().lines, chatStore.subscribe, saidSomething, record),
    ];
    return () => stops.forEach((stop) => stop());
  }, [entered]);
}
