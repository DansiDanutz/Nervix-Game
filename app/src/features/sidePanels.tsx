/** The built-in side panels, registered in their original menu order. */
import type { ReactNode } from "react";
import { AuthPanel } from "../ui/AuthPanel";
import { CheckoutPanel } from "../ui/CheckoutPanel";
import { AdsPanel } from "../ui/AdsPanel";
import { AdminPanel } from "../ui/AdminPanel";
import { createRegistry, register } from "./registry";
import { avatarPanel } from "./avatarPanel";
import { privacyPanel } from "./privacyPanel";
import { membershipPanel } from "./membershipPanel";
import { passportPanel, passportQueuePanel } from "./passportPanel";
import { controlSettingsPanel } from "./controlSettingsPanel";
import { deedWizardPanel } from "./deedWizardPanel";
import { handbookPanel } from "./handbookPanel";
import { postcardPanel } from "./postcardPanel";
import { journalPanel } from "./journalPanel";
import { noticeBoardPanel } from "./noticeBoardPanel";
import { explorerFirstsPanel } from "./explorerFirstsPanel";
import { marketPanel } from "./marketPanel";
import { townMapPanel } from "./townMapPanel";
import { districtMoodPanel } from "./districtMoodPanel";
import { districtShowcasePanel } from "./districtShowcasePanel";
import type { PanelContext, PanelFeature, PanelRegistry } from "./panelContext";

const MenuButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" className="app__account" onClick={onClick}>{label}</button>
);

const account: PanelFeature = {
  id: "account", slot: "side", order: 10,
  render: ({ isOpen, setOpen, session, onSignedIn }: PanelContext) => (
    <>
      {isOpen("account") && <AuthPanel onSignedIn={(s) => { onSignedIn(s); setOpen("account", false); }} />}
      {!isOpen("account") && (
        <MenuButton label={session?.verified ? `Verified: ${session.displayName}` : "Sign in with email"} onClick={() => setOpen("account", true)} />
      )}
    </>
  ),
};

const orders: PanelFeature = {
  id: "orders", slot: "side", order: 30,
  render: ({ isOpen, setOpen, session }) => (
    <>
      {session && !isOpen("orders") && <MenuButton label="Orders" onClick={() => setOpen("orders", true)} />}
      {isOpen("orders") && session && <CheckoutPanel userId={session.userId} />}
    </>
  ),
};

const guide: PanelFeature = {
  id: "guide", slot: "side", order: 40,
  render: ({ entered, showGuide, openGuide }) => entered && !showGuide && <MenuButton label="District guide (G)" onClick={openGuide} />,
};

const ads: PanelFeature = {
  id: "ads", slot: "side", order: 50,
  render: ({ isOpen, setOpen, session }) => (
    <>
      {!isOpen("ads") && session && <MenuButton label="Advertising" onClick={() => setOpen("ads", true)} />}
      {isOpen("ads") && session && <AdsPanel merchantId="mer_1" />}
    </>
  ),
};

const admin: PanelFeature = {
  id: "admin", slot: "side", order: 60,
  render: ({ session }) => session?.role === "admin" && <AdminPanel userId={session.userId} />,
};

/**
 * Talk to the merchant and the owner's workspace (CT2) are house panels: see
 * features/interiorPanels.tsx and ui/InteriorPanelHost.tsx (the side column is
 * hidden inside houses). Milestones add a panel with one more `register` here (the lead holds the shell token). */
const builtIn: PanelRegistry = register(
  register(
    register(
      [account, orders, guide, ads, admin, avatarPanel, privacyPanel, controlSettingsPanel, membershipPanel, passportPanel, passportQueuePanel].reduce(register, createRegistry<PanelContext, ReactNode>()),
      deedWizardPanel, // M4: menu order comes from its `order` (after Membership, before Business passport).
    ),
    handbookPanel, // W3: the menu's first entry (its `order`), so the tall panel opens at the top of the column.
  ),
  postcardPanel, // W5: photo mode, under the district guide (its `order`).
);

/** W4: the traveller's journal; its place in the menu comes from its `order` (under the account entry). */
const withJournal: PanelRegistry = register(builtIn, journalPanel);

/** The town map's menu entry (M opens the same map); its place comes from its `order` (under the guide). */
const withTownMap: PanelRegistry = register(withJournal, townMapPanel);
/** The town notice board, under the journal (its `order`). */
const withNoticeBoard: PanelRegistry = register(withTownMap, noticeBoardPanel);
/** Explorer firsts, under the notice board (its `order`). */
const withExplorerFirsts: PanelRegistry = register(withNoticeBoard, explorerFirstsPanel);
/** The Market Corner's tips, under the explorer firsts (its `order`). */
const withMarket: PanelRegistry = register(withExplorerFirsts, marketPanel);
/** Golden Hour <-> Festival Night toggle (N does the same), under Postcard (its `order`). */
const withMood: PanelRegistry = register(withMarket, districtMoodPanel);
/** Open Shops directory & NervixPay merchant conversion CTA on Fountain Square. */
export const sidePanels: PanelRegistry = register(withMood, districtShowcasePanel);
