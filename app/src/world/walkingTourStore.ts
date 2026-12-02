/**
 * This page's walking tour (world/walkingTours.ts holds the rules): started and ended from the
 * town map and the tour card, walked and kept by shell/useWalkingTour.ts, and read by the compass
 * strip, the map and the Journal's tally. A module store, so those leaves need no props threaded
 * through the shell.
 */
import { distanceToMarker } from "../scene/marker";
import { whereFrom, wind } from "./bearing";
import { WALKING_TOURS } from "./walkingTourLeaflets";
import { createWalksStore, nextStopOf, type TourTools } from "./walkingTours";

export { WALKING_TOURS };

/** The guide's own measures, as the compass strip uses them. */
export const TOUR_TOOLS: TourTools = Object.freeze({ distanceTo: distanceToMarker, whereFrom, wind });

export const walksStore = createWalksStore(WALKING_TOURS);

/** The landmark to mark on the compass and the map, or null: a string, so a subscriber re-renders only when it changes. */
export const tourStopNow = (): string | null => nextStopOf(walksStore.get().active, WALKING_TOURS);
