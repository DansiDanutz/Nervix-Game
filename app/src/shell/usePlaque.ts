import { useCallback, useEffect, useMemo, useState } from "react";
import type { Marker } from "../scene/marker";
import { LANDMARKS } from "../world/landmarks";
import { tallyStore } from "../world/tallyStore";
import { nextOpenPlaque, plaqueOf, plaqueOffer, togglePlaque, type Plaque } from "../world/plaques";

export interface PlaqueContext {
  /** The landmark the HUD prompts for: null until the player explores (App.tsx `landmark`). */
  landmark: Marker | null;
  exploring: boolean;
  placeKind: string;
  seated: boolean;
  sealWaiting: boolean;
  /** Photo mode is on (shell/usePostcardMode): the HUD is hidden. */
  photoMode: boolean;
}

export interface PlaqueState {
  /** The plaque that can be read from here. */
  offer: Plaque | null;
  /** The plaque being read. */
  open: Plaque | null;
  toggle: () => void;
  close: () => void;
}

/** The landmark plaque in reach and whether it is being read (world/plaques.ts holds the rules). */
export function usePlaque({ landmark, exploring, placeKind, seated, sealWaiting, photoMode }: PlaqueContext): PlaqueState {
  const [openId, setOpenId] = useState<string | null>(null);
  const offer = useMemo(
    () => plaqueOffer(LANDMARKS, { exploring, placeKind, seated, nearbyId: landmark?.id ?? null, sealWaiting, photoMode }),
    [exploring, placeKind, seated, landmark?.id, sealWaiting, photoMode],
  );
  // Derived, so the card is gone on the very render the player leaves; the effect then forgets it,
  // so that walking back shows the prompt and not an open card.
  const stillOpen = nextOpenPlaque(openId, offer);
  useEffect(() => {
    if (stillOpen !== openId) setOpenId(stillOpen);
  }, [stillOpen, openId]);
  const toggle = useCallback(() => setOpenId((id) => togglePlaque(id, offer)), [offer]);
  const close = useCallback(() => setOpenId(null), []);
  const open = useMemo(() => plaqueOf(LANDMARKS, stillOpen), [stillOpen]);
  // The traveller's tally counts a plaque once its card is open.
  useEffect(() => {
    if (open) tallyStore.dispatch({ type: "plaque", id: open.id });
  }, [open]);
  return { offer, open, toggle, close };
}
