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

/** The tokens of the analysed start of a message. A cut message loses its last token: it may be half a word. */
function analysedTokens(message) {
  if (typeof message !== "string") return [];
  const tokens = tokensOf(message.slice(0, ANALYSED_MESSAGE_MAX));
  return message.length > ANALYSED_MESSAGE_MAX ? tokens.slice(0, -1) : tokens;
}

/**
 * A visitor's message as the assistant reads it: `sequence` is everything
 * said, in order; `tokens` the same as a set (to recognise phrases such as
 * "how much"); `asked` the words that carry meaning.
 */
export function readMessage(message) {
  const sequence = Object.freeze(analysedTokens(message));
  return Object.freeze({ sequence, tokens: new Set(sequence), asked: new Set(sequence.filter(isWord)) });
}
