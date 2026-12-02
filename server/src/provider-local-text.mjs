/**
 * How the offline assistant reads text: the words of a message, a knowledge
 * entry or a product name. Pure, linear in the length of the text.
 */

/** Words too common to tell one question or one knowledge entry from another. */
const STOPWORDS = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "is", "are", "do", "i", "my", "you", "your", "it", "for", "on", "with", "how", "what", "when", "where"]);
const WORD_BREAK = /[^a-z0-9ăâîșț]+/i;
const WORD_LENGTH_MIN = 2;

/** The distinct lower-case words of a text, without stopwords and single letters. */
export function wordsOf(text) {
  return new Set(
    String(text)
      .toLowerCase()
      .split(WORD_BREAK)
      .filter((word) => word.length >= WORD_LENGTH_MIN && !STOPWORDS.has(word)),
  );
}
