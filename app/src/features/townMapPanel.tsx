/** The town map's menu entry, for one `register` line in sidePanels.tsx. The map itself is mounted by the shell (ui/TownMapPanel.tsx). */
import { useSyncExternalStore } from "react";
import { TOWN_MAP_OPENER_ID } from "../ui/TownMapPanel";
import { townMapOpen } from "../world/townMap";
import { usePlace } from "../world/usePlace";
import type { PanelFeature } from "./panelContext";

export const TOWN_MAP_PANEL_ID = "town-map";

/** Shown while the map is closed, and only in the square the map draws. */
function TownMapButton() {
  const open = useSyncExternalStore(townMapOpen.subscribe, townMapOpen.get);
  const place = usePlace();
  if (open || place.kind !== "plaza") return null;
  return <button id={TOWN_MAP_OPENER_ID} type="button" className="app__account" onClick={() => townMapOpen.set(true)}>Town map (M)</button>;
}

/**
 * Under the District guide and the postcard entry. M opens the same map with the menu closed
 * (input/keys.ts), so the open state lives in a store (world/townMap.ts), not in the panel host.
 */
export const townMapPanel: PanelFeature = {
  id: TOWN_MAP_PANEL_ID, slot: "side", order: 42,
  render: ({ entered }) => entered && <TownMapButton />,
};
