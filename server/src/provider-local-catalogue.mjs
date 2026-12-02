/**
 * What the offline assistant can say from the merchant's own catalogue:
 * the range, a product and its price, several matching products, or the
 * cheapest and the most expensive.
 *
 * Pure. Every name and amount in a reply comes from the catalogue; a price is
 * stated only when money-format.mjs can word it safely. When the visitor asks
 * for something the catalogue does not list, the answer is null, never "no":
 * the catalogue may be partial, so not knowing is the honest answer.
 */

import { FULFILLMENT_MODES } from "./ledger.mjs";
import { currencyCode, formatPrice } from "./money-format.mjs";
import { wordsOf } from "./provider-local-text.mjs";
import { CATALOGUE_QUESTIONS, CHEAPEST_QUESTIONS, PRICIEST_QUESTIONS, FRAME_WORDS, saysAny } from "./provider-local-lexicon.mjs";

/** Products named when the visitor asks about the range. */
export const LIST_NAMED_MAX = 5;
/** Products named when several match what the visitor asked for. */
export const MATCHES_NAMED_MAX = 3;
/** "coffee" and "coffees" are one word: a stem this long, and an ending no longer than this. */
const STEM_LENGTH_MIN = 3;
const ENDING_LENGTH_MAX = 4;

const PRICE_NOT_AVAILABLE = "price not available here";
const WHITESPACE = /\s+/g;

/** The two ends of a price range: how each is asked for, worded and found. Amounts are integers, only compared. */
const EXTREMES = Object.freeze([
  Object.freeze({ questions: CHEAPEST_QUESTIONS, label: "cheapest", beats: (amountMinor, best) => amountMinor < best }),
  Object.freeze({ questions: PRICIEST_QUESTIONS, label: "most expensive", beats: (amountMinor, best) => amountMinor > best }),
]);
/** What an extreme is the extreme of, in words. */
const WHOLE_CATALOGUE = Object.freeze({ one: "item in the catalogue", many: "items in the catalogue" });
const MATCHES_ONLY = Object.freeze({ one: "matching item", many: "matching items" });

const cleanName = (name) => (typeof name === "string" ? name.replace(WHITESPACE, " ").trim() : "");

/** A catalogue entry as the assistant words it, or null when it has no name to say. */
function readProduct(entry) {
  const name = cleanName(entry?.name);
  if (!name) return null;
  return Object.freeze({
    name,
    words: wordsOf(name),
    price: formatPrice(entry.unitAmountMinor, entry.currency),
    amountMinor: entry.unitAmountMinor,
    currency: currencyCode(entry.currency),
    fulfilment: FULFILLMENT_MODES.includes(entry.fulfillment) ? entry.fulfillment : null,
  });
}

/** The nameable products of `context.catalog`, in catalogue order. */
export function readProducts(catalog) {
  return Object.freeze((Array.isArray(catalog) ? catalog : []).map(readProduct).filter(Boolean));
}

const isInflection = (stem, word) =>
  stem.length >= STEM_LENGTH_MIN && word.length - stem.length <= ENDING_LENGTH_MAX && word.startsWith(stem);
const sameWord = (asked, named) => asked === named || isInflection(asked, named) || isInflection(named, asked);
const countHits = (product, subject) => subject.filter((asked) => [...product.words].some((named) => sameWord(asked, named))).length;

/**
 * The products whose names share the most words with what was asked, the
 * plainest name first ("Latte" before "Oat latte"); catalogue order breaks ties.
 */
function matchProducts(products, subject) {
  const scored = products.map((product) => ({ product, hits: countHits(product, subject) })).filter((match) => match.hits > 0);
  const most = scored.reduce((max, match) => Math.max(max, match.hits), 0);
  return scored.filter((match) => match.hits === most).map((match) => match.product).sort((a, b) => a.words.size - b.words.size);
}

/**
 * A message read as a question about the catalogue: `subject` is the words
 * that could name a product, `matches` the products they name.
 */
export function readQuestion({ tokens, asked }, products) {
  const subject = [...asked].filter((word) => !FRAME_WORDS.has(word));
  const extremes = EXTREMES.filter((extreme) => saysAny(tokens, extreme.questions));
  return Object.freeze({
    products,
    subject,
    matches: matchProducts(products, subject),
    extremes,
    isCatalogueQuestion: extremes.length > 0 || saysAny(tokens, CATALOGUE_QUESTIONS),
  });
}

/**
 * A knowledge entry that shares only the question's own words ("have",
 * "much") with a catalogue question does not answer for a product the
 * catalogue lists: "Do you have coffee?" is about coffee, not parking.
 */
export function outranksKnowledge(question, knowledgeHits) {
  if (!question.isCatalogueQuestion || question.matches.length === 0) return false;
  return !knowledgeHits.some((word) => question.subject.includes(word));
}

const inWords = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const withPrice = (product) => `${product.name} (${product.price ?? PRICE_NOT_AVAILABLE})`;

function describeProduct(product) {
  if (product.price === null) return `${product.name} is in the catalogue, but I can't state its price reliably.`;
  return `${product.name} is ${product.price}${product.fulfilment ? `, ${product.fulfilment}` : ""}.`;
}

function describeMatches(matches) {
  const more = matches.length - MATCHES_NAMED_MAX;
  const rest = more <= 0 ? "" : more === 1 ? " 1 more also matches." : ` ${more} more also match.`;
  return `Matching items in the catalogue: ${inWords(matches.slice(0, MATCHES_NAMED_MAX).map(withPrice))}.${rest}`;
}

function describeRange(products) {
  const more = products.length - LIST_NAMED_MAX;
  const rest = more <= 0 ? "" : more === 1 ? " There is 1 more item." : ` There are ${more} more items.`;
  return `The catalogue lists ${inWords(products.slice(0, LIST_NAMED_MAX).map(withPrice))}.${rest}`;
}

/** Prices can be compared only when every one can be worded and all are in one currency. */
const isComparable = (pool) => pool.length > 0 && pool.every((product) => product.price !== null && product.currency === pool[0].currency);

function describeExtreme(pool, { label, beats }, scope) {
  const best = pool.map((product) => product.amountMinor).reduce((found, amountMinor) => (beats(amountMinor, found) ? amountMinor : found));
  const tied = pool.filter((product) => product.amountMinor === best);
  const names = inWords(tied.slice(0, MATCHES_NAMED_MAX).map((product) => product.name));
  if (tied.length === 1) return `The ${label} ${scope.one} is ${names} at ${tied[0].price}.`;
  const more = tied.length - MATCHES_NAMED_MAX;
  const rest = more <= 0 ? "" : more === 1 ? " 1 more costs the same." : ` ${more} more cost the same.`;
  return `The ${label} ${scope.many} are ${names} at ${tied[0].price} each.${rest}`;
}

/**
 * The cheapest and/or most expensive of what was asked about: the whole
 * catalogue when the question names nothing, else the products it names.
 * Null when it names something the catalogue does not list (no matches), or
 * the prices cannot be compared.
 */
function describeExtremes({ products, subject, matches, extremes }) {
  const namesNothing = subject.length === 0;
  const pool = namesNothing ? products : matches;
  if (!isComparable(pool)) return null;
  return extremes.map((extreme) => describeExtreme(pool, extreme, namesNothing ? WHOLE_CATALOGUE : MATCHES_ONLY)).join(" ");
}

/** The catalogue's answer, or null when the catalogue does not hold one. */
export function answerQuestion(question) {
  const { products, subject, matches, extremes, isCatalogueQuestion } = question;
  if (extremes.length > 0) return describeExtremes(question);
  if (matches.length === 1) return describeProduct(matches[0]);
  if (matches.length > 1) return describeMatches(matches);
  if (subject.length === 0 && isCatalogueQuestion && products.length > 0) return describeRange(products);
  return null;
}
