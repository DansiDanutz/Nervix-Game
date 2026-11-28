/**
 * Client copy of the server's display-name policy (server/src/display-name.mjs),
 * so the profile card can explain a refusal before sending anything. The server
 * stays the authority: it also applies the moderation deny-list and the no-links
 * rule, which the card learns about from the 400 it returns. Pure module.
 */

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 40;

export type NameRefusal = "length" | "characters" | "reserved" | "moderated";
export type NameCheck = Readonly<{ ok: true; name: string } | { ok: false; reason: NameRefusal }>;

const ALLOWED = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._'+&()-]*$/u;
const ID_SHAPED = /^(?:usr|demo|p|prop|bld|mer)_/i;
const RESERVED: ReadonlySet<string> = new Set([
  "guest", "anonymous", "anon", "you", "admin", "administrator", "moderator", "mod", "staff", "support", "system",
]);
const RESERVED_PREFIX = "nervix";
/** The name the server stores when none was given (routes/session.mjs). */
const NEUTRAL_NAME = "traveler";
const REFUSALS: readonly NameRefusal[] = Object.freeze(["length", "characters", "reserved", "moderated"]);

const compact = (name: string) => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const clean = (raw: string) => raw.normalize("NFKC").replace(/\s+/g, " ").trim();
const refuse = (reason: NameRefusal): NameCheck => Object.freeze({ ok: false, reason });

function isReserved(name: string): boolean {
  const folded = compact(name);
  return ID_SHAPED.test(name) || RESERVED.has(folded) || folded.startsWith(RESERVED_PREFIX);
}

/** The cleaned name, or why the server would refuse it (moderation excepted). */
export function checkDisplayName(raw: string): NameCheck {
  const name = clean(raw);
  const length = [...name].length;
  if (length < DISPLAY_NAME_MIN || length > DISPLAY_NAME_MAX) return refuse("length");
  if (!ALLOWED.test(name)) return refuse("characters");
  if (isReserved(name)) return refuse("reserved");
  return Object.freeze({ ok: true, name });
}

const MESSAGES: Readonly<Record<NameRefusal, string>> = Object.freeze({
  length: `Use ${DISPLAY_NAME_MIN} to ${DISPLAY_NAME_MAX} characters.`,
  characters: "Start with a letter or number; use letters, numbers, spaces and . _ - ' + & ( ) only.",
  reserved: "That name is reserved. Please pick another.",
  moderated: "That name is not allowed here. Please pick another.",
});

export const nameMessage = (reason: NameRefusal | null): string => (reason ? MESSAGES[reason] : "");

/** The refusal behind a server 400 invalid_display_name ("display name refused: <reason>"), else null. */
export function refusalFromError(error: unknown): NameRefusal | null {
  const e = error as { status?: unknown; code?: unknown; message?: unknown } | null;
  if (!e || e.status !== 400 || e.code !== "invalid_display_name") return null;
  const reason = String(e.message ?? "").split(":").pop()?.trim() as NameRefusal;
  return REFUSALS.includes(reason) ? reason : "characters";
}

/** The current name to prefill, when it would pass and is not the neutral default. */
export function suggestedName(current: string | null | undefined): string {
  if (!current) return "";
  const check = checkDisplayName(current);
  return check.ok && compact(check.name) !== NEUTRAL_NAME ? check.name : "";
}
