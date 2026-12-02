/**
 * The offline merchant assistant: deterministic, no network, no model.
 *
 * It answers only from what the merchant approved (`context.knowledge`) and
 * from the merchant's own catalogue (`context.catalog`), and returns null when
 * neither has the answer, so the agent says it does not know instead of
 * inventing one. Nothing from the visitor's message is ever put in a reply.
 */

import { FULFILLMENT_MODES } from "./ledger.mjs";
import { formatPrice } from "./money-format.mjs";
import { wordsOf } from "./provider-local-text.mjs";

/** A knowledge entry answers when it shares at least this share of the question's words. */
export const KNOWLEDGE_MATCH_MIN = 0.34;

const NO_KNOWLEDGE = Object.freeze({ entry: null, score: 0 });

/** Two words overlap when they are equal or one starts the other ("open", "opening"). */
function overlaps(word, known) {
  if (known.has(word)) return true;
  for (const other of known) if (other.startsWith(word) || word.startsWith(other)) return true;
  return false;
}

const countOverlaps = (asked, known) => [...asked].filter((word) => overlaps(word, known)).length;

/** The entry sharing the largest share of the asked words; the first one wins a tie. */
function bestKnowledge(knowledge, asked) {
  return knowledge
    .map((entry) => ({ entry, score: countOverlaps(asked, wordsOf(entry.text)) / asked.size }))
    .reduce((best, candidate) => (candidate.score > best.score ? candidate : best), NO_KNOWLEDGE);
}

/** The first catalogue product whose name or sku shares a word with the question. */
function findProduct(catalog, asked) {
  return catalog.find((product) => countOverlaps(asked, wordsOf(`${product.name} ${product.sku}`)) > 0) ?? null;
}

/** One catalogue product in words. The price is stated only when it can be worded safely. */
function describeProduct(product) {
  const price = formatPrice(product.unitAmountMinor, product.currency);
  if (price === null) return `${product.name} is in the catalogue, but I can't state its price reliably.`;
  const fulfilment = FULFILLMENT_MODES.includes(product.fulfillment) ? `, ${product.fulfillment}` : "";
  return `${product.name} is ${price}${fulfilment}.`;
}

export const localProvider = Object.freeze({
  name: "local",
  complete({ context, message }) {
    const asked = wordsOf(message);
    if (asked.size === 0) return null;
    const knowledge = bestKnowledge(context.knowledge, asked);
    if (knowledge.score >= KNOWLEDGE_MATCH_MIN) return knowledge.entry.text;
    const product = findProduct(context.catalog ?? [], asked);
    return product ? describeProduct(product) : null;
  },
});
