/** W5: the side-menu entry for photo mode, for one `register` line in sidePanels.tsx. P does the same. */
import { enterPostcard } from "../world/postcard";
import { postcardStore } from "../ui/usePostcardMode";
import type { PanelFeature } from "./panelContext";

const openPostcard = () => postcardStore.apply(enterPostcard);

export const postcardPanel: PanelFeature = {
  // Right under the district guide (40): the other thing in the menu that has a key of its own.
  id: "postcard", slot: "side", order: 41,
  render: ({ entered }) => entered && <button type="button" className="app__account" onClick={openPostcard}>Postcard (P)</button>,
};
