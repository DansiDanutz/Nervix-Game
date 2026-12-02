/**
 * How the offline assistant reads text: the words of a message, a knowledge
 * entry or a product name. Pure, and linear in the length of the text: the
 * only patterns are single character classes, which cannot backtrack.
 */

/** Only this much of a visitor's message is analysed; the rest is ignored. */
export const ANALYSED_MESSAGE_MAX = 500;

/** Words too common to tell one question or one knowledge entry from another. */
const STOPWORDS = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "is", "are", "do", "i", "my", "you", "your", "it", "for", "on", "with", "how", "what", "when", "where"]);
const COMBINING_MARKS = /\p{M}+/gu;
const WORD_BREAK = /[^a-z0-9]+/;
const WORD_LENGTH_MIN = 2;

/** Lower case without diacritics, so "Pâine", "pâine" and "paine" read the same in either Romanian spelling. */
const fold = (text) => text.toLowerCase().normalize("NFD").replace(COMBINING_MARKS, "");

const isWord = (token) => token.length >= WORD_LENGTH_MIN && !STOPWORDS.has(token);

/** Every run of letters and digits in a text, folded. Anything that is not text has none. */
function tokensOf(text) {
  return typeof text === "string" ? fold(text).split(WORD_BREAK).filter(Boolean) : [];
}

/** The distinct words of a text that carry meaning: no stopwords, no single letters. */
export function wordsOf(text) {
  return new Set(tokensOf(text).filter(isWord));
}

/**
 * A visitor's message as the assistant reads it: `tokens` is everything said
 * (to recognise phrases such as "how much"), `asked` the words that carry meaning.
 */
export function readMessage(message) {
  const tokens = tokensOf(typeof message === "string" ? message.slice(0, ANALYSED_MESSAGE_MAX) : "");
  return Object.freeze({ tokens: new Set(tokens), asked: new Set(tokens.filter(isWord)) });
}
