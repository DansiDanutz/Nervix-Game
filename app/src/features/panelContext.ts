import type { ReactNode } from "react";
import type { Session } from "../net/api";
import type { District } from "../scene/districts";
import type { BoardDoor } from "../world/noticeBoard";
import type { QuestState } from "../world/questFlow";
import type { Feature, Registry } from "./registry";

/** What the town notice board reads from the shell (features/noticeBoardPanel.tsx). */
export interface BoardContext {
  /** The merchant doors open on the square, labelled from the runtime directory (world/useWorldDirectory.ts). */
  readonly doors: readonly BoardDoor[];
  /** The directory has been read: until then no door is open and nothing can be said about it. */
  readonly loaded: boolean;
  /** The player is on the square, where a bearing to a door means something. */
  readonly atPlaza: boolean;
  readonly getPosition: () => Readonly<{ x: number; z: number }>;
  readonly quest: QuestState | null;
}

/** What a registered panel can read and do. PanelHost adds the open/closed state. */
export interface ShellContext {
  session: Session | null;
  propertyId: string | null;
  entered: boolean;
  showGuide: boolean;
  /** The district loaded from ?district= (default district when absent). */
  district: District;
  board: BoardContext;
  openGuide: () => void;
  onSignedIn: (session: Session & { verified: boolean }) => void;
}

export interface PanelContext extends ShellContext {
  isOpen: (id: string) => boolean;
  setOpen: (id: string, open: boolean) => void;
}

export type PanelFeature = Feature<PanelContext, ReactNode>;
export type PanelRegistry = Registry<PanelContext, ReactNode>;
