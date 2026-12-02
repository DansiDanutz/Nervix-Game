/**
 * Pure rules for the Traveller's Handbook panel (W3): the search, the key
 * marks and the word count. No React, no DOM and no runtime imports, so
 * `node --test` loads it as is. Nothing is mutated: a narrowed view is built
 * from new frozen objects that share the handbook's own frozen entries.
 */
import type { Handbook, HandbookEntry, HandbookSection } from "./handbookContent";

/** Longest search text read; the field's maxLength is the same number. */
export const QUERY_MAX_CHARS = 60;

/** A key name is written between two of these in the content: "Hold `W` to walk". */
const KEY_MARK = "`";
const KEY_PATTERN = /`([^`]+)`/g;
const COMBINING_MARKS = /\p{M}/gu;
const CURLY_APOSTROPHES = /[‘’]/g;
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export interface TextSegment {
  readonly text: string;
  /** True for a key name, which the panel renders as <kbd>. */
  readonly key: boolean;
}

const segment = (text: string, key: boolean): TextSegment => Object.freeze({ text, key });

/** A text split at its key marks, in order. An unpaired mark stays plain text. */
export function segmentsOf(text: string): readonly TextSegment[] {
  const found: TextSegment[] = [];
  let from = 0;
  for (const match of text.matchAll(KEY_PATTERN)) {
    if (match.index > from) found.push(segment(text.slice(from, match.index), false));
    found.push(segment(match[1], true));
    from = match.index + match[0].length;
  }
  if (from < text.length) found.push(segment(text.slice(from), false));
  return Object.freeze(found);
}

/** The text as read aloud or counted: key marks removed, key names kept. */
export function plainText(text: string): string {
  return segmentsOf(text).map((s) => s.text).join("");
}

/** The key names a text marks, in order, repeats included. */
export function keysIn(text: string): readonly string[] {
  return Object.freeze(segmentsOf(text).filter((s) => s.key).map((s) => s.text));
}

/** Words in a text: runs of non-space that hold a letter or a digit. */
export function wordCount(text: string): number {
  return plainText(text).split(/\s+/).filter((word) => HAS_LETTER_OR_DIGIT.test(word)).length;
}

/** Every string a reader meets, in reading order: the title, then each section's title, intro and entries. */
export function handbookText(handbook: Handbook): readonly string[] {
  const ofSection = (s: HandbookSection) => [s.title, ...(s.intro === null ? [] : [s.intro]), ...s.entries.flatMap((e) => [e.title, e.body])];
  return Object.freeze([handbook.title, ...handbook.sections.flatMap(ofSection)]);
}

export function handbookWordCount(handbook: Handbook): number {
  return handbookText(handbook).reduce((total, text) => total + wordCount(text), 0);
}

/** The query as searched and shown: trimmed, single-spaced, capped. Anything but a string is empty. */
export function cleanQuery(raw: string): string {
  if (typeof raw !== "string") return "";
  return [...raw.replace(/\s+/g, " ").trim()].slice(0, QUERY_MAX_CHARS).join("").trim();
}

/** The form two texts are compared in: no key marks, no accents, one apostrophe, lower case. */
export function foldText(text: string): string {
  return text
    .replaceAll(KEY_MARK, "")
    .replace(CURLY_APOSTROPHES, "'")
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase();
}

export interface HandbookView {
  /** The cleaned query; "" when nothing is being searched. */
  readonly query: string;
  readonly filtered: boolean;
  /** Sections with something to show, in handbook order. */
  readonly sections: readonly HandbookSection[];
  /** Entries shown across those sections. */
  readonly entryCount: number;
  /** A search that found nothing. */
  readonly empty: boolean;
}

const countEntries = (sections: readonly HandbookSection[]) => sections.reduce((n, s) => n + s.entries.length, 0);

const view = (query: string, sections: readonly HandbookSection[]): HandbookView =>
  Object.freeze({ query, filtered: query !== "", sections, entryCount: countEntries(sections), empty: query !== "" && sections.length === 0 });

/**
 * One section as a search sees it: whole when its title or intro matches,
 * else only its matching entries, else nothing (null).
 */
function narrow(section: HandbookSection, needle: string): HandbookSection | null {
  const has = (text: string | null) => text !== null && foldText(text).includes(needle);
  if (has(section.title) || has(section.intro)) return section;
  const entries = section.entries.filter((e: HandbookEntry) => has(e.title) || has(e.body));
  return entries.length === 0 ? null : Object.freeze({ ...section, entries: Object.freeze(entries) });
}

/**
 * The handbook as a search for `rawQuery` shows it: a case-insensitive
 * substring match over section titles and intros, entry titles and bodies.
 */
export function searchHandbook(handbook: Handbook, rawQuery: string): HandbookView {
  const query = cleanQuery(rawQuery);
  if (query === "") return view("", handbook.sections);
  const needle = foldText(query);
  // A query made only of key marks has nothing left to look for.
  if (needle.trim() === "") return view(query, Object.freeze([]));
  const sections = handbook.sections.map((s) => narrow(s, needle)).filter((s): s is HandbookSection => s !== null);
  return view(query, Object.freeze(sections));
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The line under the search field, also announced to screen readers. */
export function resultSummary(v: HandbookView): string {
  if (v.empty) return `Nothing found for “${v.query}”.`;
  if (!v.filtered) return `All ${plural(v.sections.length, "section", "sections")}.`;
  return `${plural(v.entryCount, "entry", "entries")} in ${plural(v.sections.length, "section", "sections")}.`;
}
