/**
 * One keyboard filter for the whole client: game keys never fire while the
 * player types into a field, Enter on a focused control belongs to that
 * control, and held movement keys never stick. Pure and duck-typed, so it is
 * testable without a DOM.
 */
const TYPING_TAGS: readonly string[] = Object.freeze(["INPUT", "TEXTAREA", "SELECT"]);
/** Elements whose own Enter behaviour (click, follow, toggle) wins over the world. */
const ACTIVATABLE_TAGS: readonly string[] = Object.freeze(["BUTTON", "A", "SUMMARY"]);
const ACTIVATABLE_ROLES: readonly string[] = Object.freeze(["button", "link", "menuitem", "tab", "checkbox", "switch"]);

interface ElementLike {
  tagName?: unknown;
  isContentEditable?: unknown;
  getAttribute?: (name: string) => string | null;
}

const asElement = (target: unknown): ElementLike | null => (target && typeof target === "object" ? (target as ElementLike) : null);

export function isTypingTarget(target: unknown): boolean {
  const el = asElement(target);
  if (!el) return false;
  if (el.isContentEditable === true) return true;
  return typeof el.tagName === "string" && TYPING_TAGS.includes(el.tagName);
}

/** True for focused controls that handle Enter themselves (and for typing targets). */
export function isActivatableTarget(target: unknown): boolean {
  if (isTypingTarget(target)) return true;
  const el = asElement(target);
  if (!el) return false;
  if (typeof el.tagName === "string" && ACTIVATABLE_TAGS.includes(el.tagName)) return true;
  const role = typeof el.getAttribute === "function" ? el.getAttribute("role") : null;
  return role !== null && ACTIVATABLE_ROLES.includes(role);
}

/** Normalised key name: lower-case for letters and named keys alike. */
export function keyName(e: { key: string }): string {
  return e.key.toLowerCase();
}

export interface KeyEventLike {
  readonly key: string;
  readonly target?: unknown;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly repeat?: boolean;
}

/** The movement keys currently held. Never mutated: every change returns a new set. */
export type HeldKeys = ReadonlySet<string>;
export const EMPTY_KEYS: HeldKeys = new Set<string>();

const META = "meta";

/**
 * A key goes down. macOS never sends keyup for keys released while Meta is
 * held, so any Meta involvement clears everything instead of risking a stuck W.
 */
export function pressKey(held: HeldKeys, e: KeyEventLike): HeldKeys {
  if (isTypingTarget(e.target)) return held;
  const key = keyName(e);
  if (key === META || e.metaKey) return EMPTY_KEYS;
  if (held.has(key)) return held;
  return new Set([...held, key]);
}

/** A key comes up (wherever focus is, so a key held into a field still releases). */
export function releaseKey(held: HeldKeys, e: KeyEventLike): HeldKeys {
  const key = keyName(e);
  if (key === META) return EMPTY_KEYS;
  if (!held.has(key)) return held;
  return new Set([...held].filter((k) => k !== key));
}

/**
 * Z resets the camera zoom (CT6): never typed into a field, with a modifier, or
 * on auto-repeat. Not R: R is the held turn-right key and turning keeps the zoom.
 */
export function isZoomResetKey(e: KeyEventLike): boolean {
  if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return false;
  return keyName(e) === "z";
}

export type ShellAction = "toggle-guide" | "close-panels" | "close-guide" | "leave-place" | "activate-target" | "collect-seal" | "leave-table" | "toggle-postcard" | "emote" | "read-plaque" | "toggle-map" | "next-tip" | "open-market";

/** The emote keys, in the order of world/emotes.ts EMOTES (1 wave, 2 bow, 3 cheer, 4 thank you); keys.test.ts holds the two lists together. */
export const EMOTE_KEYS: readonly string[] = Object.freeze(["1", "2", "3", "4"]);

export interface ShellKeyInput extends KeyEventLike {
  /** A side panel or menu is open and visible (Esc closes it before anything else). */
  readonly panelsOpen: boolean;
  readonly atPlaza: boolean;
  /** A door or exit is in reach. */
  readonly hasTarget: boolean;
  readonly canCollectSeal: boolean;
  /** Sitting at a poker table (table app seat flow): Esc leaves the table, world keys are off. */
  readonly seated?: boolean;
  /** The seat is at the Market Corner: E and Enter also open the tips (world/useMarketSeat.ts). */
  readonly marketSeated?: boolean;
  /** Standing at the town guide, who is giving a tip (world/townGuide.ts). */
  readonly guideTalking?: boolean;
  /** A landmark's plaque is on offer where the player stands (world/plaques.ts). */
  readonly canReadPlaque?: boolean;
}

const NONE: readonly ShellAction[] = Object.freeze([]);
const only = (...actions: ShellAction[]): readonly ShellAction[] => Object.freeze(actions);

function escapeActions(input: ShellKeyInput): readonly ShellAction[] {
  if (input.panelsOpen) return only("close-panels");
  // Holding Esc may close panels one by one, but never also closes the guide or leaves.
  if (input.repeat) return NONE;
  if (input.seated) return only("leave-table");
  return input.atPlaza ? only("close-guide") : only("close-guide", "leave-place");
}

function useActions(key: string, input: ShellKeyInput): readonly ShellAction[] {
  if (input.repeat) return NONE;
  if (key === "enter" && isActivatableTarget(input.target)) return NONE;
  if (input.hasTarget) return only("activate-target");
  return key === "e" && input.canCollectSeal ? only("collect-seal") : NONE;
}

/** E with no door and no seal to take asks the town guide, when the player stands there, for the next tip. */
function useOrAsk(key: string, input: ShellKeyInput): readonly ShellAction[] {
  const used = useActions(key, input);
  return used.length === 0 && key === "e" && !input.repeat && input.guideTalking ? only("next-tip") : used;
}

/** Seated at the Market Corner, E or Enter opens the tips (never Enter on a focused button, never auto-repeat). */
function seatedActions(key: string, input: ShellKeyInput): readonly ShellAction[] {
  if (!input.marketSeated || input.repeat || (key !== "e" && key !== "enter")) return NONE;
  return key === "enter" && isActivatableTarget(input.target) ? NONE : only("open-market");
}

/** What one shell keydown does: G guide, P postcard, 1 to 4 emotes, F plaque, M map, Esc panels → guide → leave, E/Enter doors, E seals, E the guide's next tip. */
export function shellKeyActions(input: ShellKeyInput): readonly ShellAction[] {
  if (isTypingTarget(input.target)) return NONE;
  if (input.metaKey || input.ctrlKey || input.altKey) return NONE;
  const key = keyName(input);
  if (key === "escape") return escapeActions(input);
  if (input.seated) return seatedActions(key, input);
  if (key === "g") return input.repeat ? NONE : only("toggle-guide");
  // W5: P turns photo mode on and off; Esc leaves it as an escape layer (ui/PostcardMode.tsx).
  if (key === "p") return input.repeat ? NONE : only("toggle-postcard");
  // Emotes: the handler reads which of the four from the same key (world/emotes.ts emoteByKey).
  if (EMOTE_KEYS.includes(key)) return input.repeat ? NONE : only("emote");
  // The town map: M opens and closes it, in the square it draws only (ui/TownMapPanel.tsx).
  if (key === "m") return input.repeat || !input.atPlaza ? NONE : only("toggle-map");
  // F reads the plaque of the landmark in reach, and puts it away again; Esc closes it as a panel.
  if (key === "f") return !input.repeat && input.canReadPlaque ? only("read-plaque") : NONE;
  if (key === "e" || key === "enter") return useOrAsk(key, input);
  return NONE;
}

/**
 * A key that activated a target is consumed (preventDefault): activating can move focus
 * onto a button (the poker-table card focuses Leave table), and the same Enter press
 * must not then click it.
 */
export const consumesKey = (actions: readonly ShellAction[]): boolean => actions.includes("activate-target");

interface VisibilitySource extends EventTarget {
  readonly visibilityState: string;
}

/**
 * Wires held movement keys to a window and document: typing never adds keys;
 * window blur, a hidden tab and any Meta press clear them. Returns the unbind.
 */
export function bindHeldKeys(win: EventTarget, doc: VisibilitySource, held: { current: HeldKeys }, changed?: (cancelled: boolean) => void): () => void {
  const down = (e: Event) => {
    const key = e as KeyboardEvent;
    held.current = pressKey(held.current, key);
    changed?.(key.metaKey || keyName(key) === META);
  };
  const up = (e: Event) => {
    held.current = releaseKey(held.current, e as KeyboardEvent);
    changed?.(keyName(e as KeyboardEvent) === META);
  };
  const clear = () => {
    held.current = EMPTY_KEYS;
    changed?.(true);
  };
  const onVisibility = () => {
    if (doc.visibilityState === "hidden") clear();
  };
  win.addEventListener("keydown", down);
  win.addEventListener("keyup", up);
  win.addEventListener("blur", clear);
  doc.addEventListener("visibilitychange", onVisibility);
  return () => {
    win.removeEventListener("keydown", down);
    win.removeEventListener("keyup", up);
    win.removeEventListener("blur", clear);
    doc.removeEventListener("visibilitychange", onVisibility);
  };
}
