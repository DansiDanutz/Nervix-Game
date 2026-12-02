/**
 * The one place the town guide's state is written (world/townGuide.ts holds the rules): the canvas
 * steps it (scene/TownGuide.tsx), and E or the card's button asks for the next tip. Each new tip
 * is read to the polite live region once, the way townsfolk captions are (scene/Pedestrians.tsx).
 */
import { announcer } from "./announce";
import { questErrand } from "./questErrand";
import { guideAnnouncement, nextGuideTip, townGuide, type GuideState } from "./townGuide";

/** Makes `next` the guide's state and announces the tip it brought, if any. */
export function tellGuide(next: GuideState): void {
  const prev = townGuide.get();
  if (next === prev) return;
  townGuide.set(next);
  const said = guideAnnouncement(prev, next);
  if (said) announcer.announce(said);
}

/** "Next tip": E with nothing else in reach, or the card's button. Does nothing while nobody is at the guide. */
export function askNextTip(): void {
  tellGuide(nextGuideTip(townGuide.get(), questErrand.get()));
}
