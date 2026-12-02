/**
 * This page's tally (world/tally.ts holds the rules): counted at the three places things happen
 * (shell/usePlaque.ts, scene/Pedestrians.tsx, ui/PostcardMode.tsx), kept and walked by
 * shell/useTally.ts, and read by the Journal panel and its notice. A module store because the
 * townsfolk live in the canvas, which is a React tree of its own.
 */
import { LANDMARKS } from "./landmarks";
import { PLAQUE_LORE } from "./plaques";
import { createTallyStore, type TallyWorld } from "./tally";
import { TOWNSFOLK_ROLES } from "./townsfolkLines";

/** What the town holds that the tally counts: every landmark with a plaque, and the four roles. */
export const TALLY_WORLD: TallyWorld = Object.freeze({
  plaques: Object.freeze(LANDMARKS.filter((l) => Object.hasOwn(PLAQUE_LORE, l.id)).map((l) => Object.freeze({ id: l.id, name: l.name }))),
  roles: TOWNSFOLK_ROLES,
});

export const tallyStore = createTallyStore(TALLY_WORLD);
