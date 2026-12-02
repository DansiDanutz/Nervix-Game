/**
 * The offline merchant assistant: deterministic, no network, no model.
 *
 * It answers only from what the merchant approved (`context.knowledge`) and
 * from the merchant's own catalogue (`context.catalog`), and returns null when
 * neither has the answer, so the agent says it does not know instead of
 * inventing one. A reply is knowledge text, catalogue names and prices, and
 * fixed wording: nothing from the visitor's message is ever put in it. There
 * is no greeting, because the context carries no welcome the merchant approved.
 */

import { readMessage, wordsOf } from "./provider-local-text.mjs";
import { answerQuestion, outranksKnowledge, readCatalogue, readQuestion } from "./provider-local-catalogue.mjs";

/** A knowledge entry answers when it shares at least this share of the question's words. */
export const KNOWLEDGE_MATCH_MIN = 0.34;

const NO_KNOWLEDGE = Object.freeze({ entry: null, hits: Object.freeze([]), score: 0 });

/** Two words overlap when they are equal or one starts the other ("open", "opening"). */
function overlaps(word, known) {
  if (known.has(word)) return true;
  for (const other of known) if (other.startsWith(word) || word.startsWith(other)) return true;
  return false;
}

function scoreEntry(entry, asked) {
  const known = wordsOf(entry.text);
  const hits = [...asked].filter((word) => overlaps(word, known));
  return { entry, hits, score: hits.length / asked.size };
}

/** The entry sharing the largest share of the asked words; the first one wins a tie. */
function bestKnowledge(knowledge, asked) {
  return (Array.isArray(knowledge) ? knowledge : [])
    .filter((entry) => typeof entry?.text === "string")
    .map((entry) => scoreEntry(entry, asked))
    .reduce((best, candidate) => (candidate.score > best.score ? candidate : best), NO_KNOWLEDGE);
}

export const localProvider = Object.freeze({
  name: "local",
  complete({ context, message }) {
    const said = readMessage(message);
    if (said.asked.size === 0) return null;
    const knowledge = bestKnowledge(context?.knowledge, said.asked);
    const question = readQuestion(said, readCatalogue(context?.catalog));
    const fromCatalogue = answerQuestion(question);
    const catalogueFirst = fromCatalogue !== null && outranksKnowledge(question, knowledge.hits);
    return knowledge.score >= KNOWLEDGE_MATCH_MIN && !catalogueFirst ? knowledge.entry.text : fromCatalogue;
  },
});
