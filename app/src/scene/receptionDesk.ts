/**
 * The reception desk of the OpenPlayers Casino: what the hostess says and
 * whether a poker seat may be taken. The server decides admission
 * (GET /casino/entry); this module only mirrors its last answer for the
 * scene, so a seat stays closed until that answer is "admitted". The merchant
 * is named only from the world directory (its house label), never here. Pure: no
 * runtime imports, unit-tested with Node type stripping.
 */
import type { CasinoEntry } from "../net/api/casino";

export type DeskState =
  | { readonly kind: "unchecked" }
  | { readonly kind: "checking" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "answered"; readonly entry: CasinoEntry };

const chips = (n: number) => n.toLocaleString("en-US");
const chipWord = (entry: CasinoEntry) => (entry.demo ? "demo chips" : "chips");

export const SEAT_REFUSAL = "Check in with the hostess at reception before you take a seat.";

/** What she says for the desk's state; `houseLabel` is the salon's merchant house in the directory, or null without one. */
export function receptionLine(state: DeskState, houseLabel: string | null): string {
  const house = houseLabel?.trim() ?? "";
  const withHouse = house && ` with ${house}`;
  if (state.kind === "checking" || state.kind === "unchecked") return `Welcome to the OpenPlayers Casino. One moment while I check your chips${withHouse}.`;
  if (state.kind === "unavailable") return "Welcome to the OpenPlayers Casino. I can't reach the chip desk right now; please try again in a moment.";
  const { entry } = state;
  if (entry.status === "sign_in") return `Welcome to the OpenPlayers Casino. Please sign in so I can check your chips${withHouse}.`;
  if (entry.status === "short") {
    return `I'm sorry: the tables need ${chips(entry.minimum)} chips and you hold ${chips(entry.chips ?? 0)}. Top up${house && ` at ${house}`} and come back.`;
  }
  return `Welcome to the OpenPlayers Casino. You hold ${chips(entry.chips ?? 0)} ${chipWord(entry)}. The tables are just past the stairs: take any free seat.`;
}

export const seatAllowed = (state: DeskState): boolean => state.kind === "answered" && state.entry.status === "admitted";

export interface AdmissionStore {
  readonly get: () => DeskState;
  readonly set: (next: DeskState) => void;
  readonly reset: () => void;
  readonly subscribe: (listener: () => void) => () => void;
}

const UNCHECKED: DeskState = Object.freeze({ kind: "unchecked" });

export function createAdmissionStore(): AdmissionStore {
  let state: DeskState = UNCHECKED;
  const listeners = new Set<() => void>();
  const set = (next: DeskState) => {
    state = next;
    for (const l of [...listeners]) l();
  };
  return Object.freeze({
    get: () => state,
    set,
    reset: () => set(UNCHECKED),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  });
}

/** The one desk of the salon: the hostess writes it, the seat activation reads it. */
export const casinoAdmission = createAdmissionStore();
