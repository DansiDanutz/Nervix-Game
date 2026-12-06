import type { EscapeStack } from "./escapeLayers";
import type { KeyEventLike, ShellKeyInput } from "./keys";

/** What the shell knows when a key goes down, apart from the event itself. */
export interface ShellState {
  readonly placeKind: string;
  readonly hasTarget: boolean;
  readonly canCollectSeal: boolean;
  /** Sitting at a poker table, or at the Market Corner. */
  readonly seated?: boolean;
  /** The seat is at the Market Corner. */
  readonly marketSeated?: boolean;
  /** The town guide is giving the player a tip. */
  readonly guideTalking?: boolean;
  /** A landmark's plaque is on offer. */
  readonly canReadPlaque?: boolean;
}

/**
 * The input to `shellKeyActions` for one keydown. Open panels come only from
 * visible registered layers, never from the place, so a house-only panel holds
 * Esc back inside a house and a hidden side column does not.
 */
export function shellInput(e: KeyEventLike, state: ShellState, stack: Pick<EscapeStack, "hasOpen">): ShellKeyInput {
  return Object.freeze({
    key: e.key, target: e.target, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, repeat: e.repeat,
    panelsOpen: stack.hasOpen(),
    atPlaza: state.placeKind === "plaza",
    hasTarget: state.hasTarget,
    canCollectSeal: state.canCollectSeal,
    seated: state.seated === true,
    marketSeated: state.marketSeated === true,
    guideTalking: state.guideTalking === true,
    canReadPlaque: state.canReadPlaque === true,
  });
}
