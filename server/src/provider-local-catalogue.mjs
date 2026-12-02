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
import {
  CATALOGUE_QUESTIONS, PRODUCT_REQUESTS, CHEAPEST_QUESTIONS, PRICIEST_QUESTIONS, CONJUNCTIONS, NAMING_WORDS, framingWords, saysAny,
} from "./provider-local-lexicon.mjs";

/**
 * Catalogue entries read per message; a longer catalogue is read in part and
 * never spoken for as a whole. Nothing upstream bounds it: getHouse
 * (store/houses.mjs) reads every listing of a house, and no route limits how
 * many a house may list (routes/offering-input.mjs).
 */
export const CATALOGUE_ANALYSED_MAX = 500;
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

/**
 * A catalogue entry as the assistant words it, or null when it has no name to say.
 *
 * The sku is deliberately not read. For a house it is the listing id
 * (house-catalogue.mjs): an internal identifier that no client screen shows a
 * visitor (the product card and the catalogue overlay show name, price,
 * category and description), so a visitor has no sku to ask for, and letting
 * messages probe ids made a fragment such as "off" match every listing.
 */
function readProduct(entry) {
  const name = cleanName(entry?.name);
  if (!name) return null;
  return Object.freeze({
    name,
    words: Object.freeze([...wordsOf(name)]),
    price: formatPrice(entry.unitAmountMinor, entry.currency),
    amountMinor: entry.unitAmountMinor,
    currency: currencyCode(entry.currency),
    fulfilment: FULFILLMENT_MODES.includes(entry.fulfillment) ? entry.fulfillment : null,
  });
}

/**
 * The nameable products of `context.catalog`, in catalogue order, from its
 * first CATALOGUE_ANALYSED_MAX entries; `isPartial` says entries were left unread.
 */
export function readCatalogue(catalog) {
  const entries = Array.isArray(catalog) ? catalog : [];
  return Object.freeze({
    products: Object.freeze(entries.slice(0, CATALOGUE_ANALYSED_MAX).map(readProduct).filter(Boolean)),
    isPartial: entries.length > CATALOGUE_ANALYSED_MAX,
  });
}

const isInflection = (stem, word) =>
  stem.length >= STEM_LENGTH_MIN && word.length - stem.length <= ENDING_LENGTH_MAX && word.startsWith(stem);
const sameWord = (asked, named) => asked === named || isInflection(asked, named) || isInflection(named, asked);
/** A product is what was asked for only when its name carries every word of it: "Latte" is not an "oat latte". */
const carries = (product, wanted) => wanted.every((asked) => product.words.some((named) => sameWord(asked, named)));

/**
 * The things asked about, as lists of the words that could name a product:
 * "a croissant and an oat latte" is [["croissant"], ["oat", "latte"]].
 */
function thingsAsked({ sequence, tokens, asked }) {
  const frames = framingWords(tokens);
  const things = sequence.reduce(
    (found, token) => (CONJUNCTIONS.has(token) ? [...found, []] : [...found.slice(0, -1), [...found.at(-1), token]]),
    [[]],
  );
  return things.map((thing) => [...new Set(thing.filter((token) => asked.has(token) && !frames(token)))]).filter((thing) => thing.length > 0);
}

/**
 * The products that are the things asked about, the plainest name first
 * ("Latte" before "Oat latte"); catalogue order breaks ties. Empty as soon as
 * one thing asked about is not listed: the honest answer is then not knowing.
 */
function matchProducts(products, things) {
  const found = things.map((wanted) => products.filter((product) => carries(product, wanted)));
  if (found.some((listed) => listed.length === 0)) return [];
  const matched = new Set(found.flat());
  return products.filter((product) => matched.has(product)).sort((a, b) => a.words.length - b.words.length);
}

/**
 * A message read as a question about the catalogue: `subject` is the words
 * that could name a product and `matches` the products they name.
 * `isCatalogueQuestion` asks about the range, a price or an extreme;
 * `asksForProduct` is that, or asking for a product ("I'd like ..."), or a
 * message that is nothing but a product's name ("croissant", "a coffee, please").
 */
export function readQuestion(said, { products, isPartial }) {
  const things = thingsAsked(said);
  const subject = [...new Set(things.flat())];
  const extremes = EXTREMES.filter((extreme) => saysAny(said.tokens, extreme.questions));
  const isCatalogueQuestion = extremes.length > 0 || saysAny(said.tokens, CATALOGUE_QUESTIONS);
  const isNameOnly = said.sequence.every((token) => subject.includes(token) || NAMING_WORDS.has(token));
  return Object.freeze({
    products,
    isPartial,
    subject,
    matches: matchProducts(products, things),
    extremes,
    isCatalogueQuestion,
    asksForProduct: isCatalogueQuestion || isNameOnly || saysAny(said.tokens, PRODUCT_REQUESTS),
  });
}

/**
 * Whether a catalogue answer goes before a knowledge entry that matched on
 * `knowledgeHits`. Knowledge that shares a word of the subject is about what
 * was asked and wins. Knowledge that shares only the question's own words
 * ("have", "much", "product") does not answer for a listed product ("Do you
 * have coffee?" is about coffee, not parking) nor for the cheapest or most
 * expensive ("What is your cheapest product?" is a price question).
 */
export function outranksKnowledge(question, knowledgeHits) {
  if (knowledgeHits.some((word) => question.subject.includes(word))) return false;
  return question.extremes.length > 0 || (question.asksForProduct && question.matches.length > 0);
}

const inWords = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const withPrice = (product) => `${product.name} (${product.price ?? PRICE_NOT_AVAILABLE})`;

function describeProduct(product) {
  if (product.price === null) return `${product.name} is in the catalogue, but I can't state its price reliably.`;
  return `${product.name} is ${product.price}${product.fulfilment ? `, ${product.fulfilment}` : ""}.`;
}

/** How a count of unnamed items ends a list when part of the catalogue was not read: a floor, never a total. */
const atLeast = (more) => (more <= 0 ? "." : `, and at least ${more} more item${more === 1 ? "" : "s"}.`);

function describeMatches(matches, isPartial) {
  const more = matches.length - MATCHES_NAMED_MAX;
  const named = `Matching items in the catalogue: ${inWords(matches.slice(0, MATCHES_NAMED_MAX).map(withPrice))}`;
  if (isPartial) return `${named}${atLeast(more)}`;
  return `${named}.${more <= 0 ? "" : more === 1 ? " 1 more also matches." : ` ${more} more also match.`}`;
}

function describeRange(products, isPartial) {
  const more = products.length - LIST_NAMED_MAX;
  const named = `The catalogue lists ${inWords(products.slice(0, LIST_NAMED_MAX).map(withPrice))}`;
  if (isPartial) return `${named}${atLeast(more)}`;
  return `${named}.${more <= 0 ? "" : more === 1 ? " There is 1 more item." : ` There are ${more} more items.`}`;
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
 * Null when it names something the catalogue does not list (no matches), the
 * prices cannot be compared, or part of the catalogue was not read.
 */
function describeExtremes({ products, isPartial, subject, matches, extremes }) {
  const namesNothing = subject.length === 0;
  const pool = namesNothing ? products : matches;
  if (isPartial || !isComparable(pool)) return null;
  return extremes.map((extreme) => describeExtreme(pool, extreme, namesNothing ? WHOLE_CATALOGUE : MATCHES_ONLY)).join(" ");
}

/**
 * The catalogue's answer, or null when the catalogue does not hold one. A
 * product is described only when the visitor asks for it: a product word in a
 * question about something else ("Are you open?" beside an "Open mic ticket")
 * is not a question about that product.
 */
export function answerQuestion(question) {
  const { products, isPartial, subject, matches, extremes, isCatalogueQuestion, asksForProduct } = question;
  if (extremes.length > 0) return describeExtremes(question);
  if (matches.length > 0 && !asksForProduct) return null;
  if (matches.length === 1) return describeProduct(matches[0]);
  if (matches.length > 1) return describeMatches(matches, isPartial);
  if (subject.length === 0 && isCatalogueQuestion && products.length > 0) return describeRange(products, isPartial);
  return null;
}
