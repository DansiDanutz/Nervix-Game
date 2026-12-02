/**
 * The words the offline assistant recognises in a question about the
 * catalogue, in English and Romanian, as wordsOf reads them (lower case, no
 * diacritics). They decide what is being asked; none is ever put in a reply.
 *
 * A phrase is a list of word groups and is said when the message has a word
 * from every group: [["how"], ["much"]] is "how much", in any order. A word of
 * a phrase frames the question only when the whole phrase is said: "cat" is a
 * question word in "cât costă", and a product word in "cat toys".
 */

/** Asking what the shop offers, whether it has something, or what something costs. */
export const CATALOGUE_QUESTIONS = Object.freeze([
  [["sell", "selling", "buy", "purchase", "available"]],
  [["offer", "offers", "product", "products", "item", "items", "menu", "catalogue", "catalog", "range"]],
  [["price", "prices", "priced", "pricing", "cost", "costs"]],
  [["how"], ["much"]],
  [["have", "got", "stock", "carry"], ["you", "what", "which", "do", "does", "any", "anything"]],
  [["vindeti", "vinzi", "aveti", "cumpar", "cumpara"]],
  [["produs", "produse", "produsele", "oferta", "oferte", "meniu", "meniul", "catalogul"]],
  [["pret", "pretul", "preturi", "preturile", "costa"]],
  [["cat"], ["costa", "e", "este", "face", "fac"]],
]);

/** Asking for a product without asking about the range: "I'd like ...", "can I have ...", "tell me about ...". */
export const PRODUCT_REQUESTS = Object.freeze([
  [["have", "want", "wants", "wanted", "need", "needs", "like", "get", "take", "order", "ordering", "find", "show", "see", "tell", "give", "looking"]],
  [["vreau", "doresc", "dori", "vrea", "caut", "iau", "arata", "arati", "aratati"]],
]);

/** Words that join two things asked about: "coffee or croissant". */
export const CONJUNCTIONS = new Set(["and", "or", "plus", "si", "sau", "ori"]);

/** Words that may stand beside a product name without making the message more than its name: "a coffee, please". */
export const NAMING_WORDS = new Set(["the", "a", "an", "some", "any", "one", "please", "pls", "thanks", "thank", "un", "o", "niste", "va", "rog", "multumesc", ...CONJUNCTIONS]);

/** Asking for the lowest-priced item. "Least expensive" is not "most expensive": each phrase needs all its groups. */
export const CHEAPEST_QUESTIONS = Object.freeze([
  [["cheapest"]],
  [["least"], ["expensive", "pricey", "costly"]],
  [["most"], ["affordable"]],
  [["lowest"], ["price", "prices", "priced", "cost"]],
  [["mai"], ["ieftin", "ieftina", "ieftine", "ieftini", "ieftinul"]],
]);

/** Asking for the highest-priced item. */
export const PRICIEST_QUESTIONS = Object.freeze([
  [["priciest", "dearest", "costliest"]],
  [["most"], ["expensive", "pricey", "costly"]],
  [["highest"], ["price", "prices", "priced", "cost"]],
  [["mai"], ["scump", "scumpa", "scumpe", "scumpi", "scumpul"]],
]);

/** Small talk and grammar: never the name of what the visitor is asking about. */
const FILLER_WORDS = Object.freeze([
  "please", "pls", "thanks", "thank", "thx", "hi", "hello", "hey", "ok", "okay", "yes", "yeah",
  "me", "we", "us", "our", "can", "could", "would", "will", "may", "might", "should", "does", "did", "am", "be", "been", "was", "were",
  "has", "had", "having", "getting", "there", "here", "this", "that", "these", "those", "which",
  "any", "some", "all", "anything", "something", "everything", "thing", "things", "stuff", "one", "ones", "other", "else", "more",
  "kind", "kinds", "type", "types", "sort", "sorts", "option", "options",
  "today", "now", "currently", "right", "just", "also", "too", "so", "very", "really", "many",
  "about", "at", "by", "from", "if", "as", "than", "then", "out", "up",
  "look", "know", "wondering", "list", "let",
  "shop", "store", "sale", "whats", "im", "ive", "ll", "ve", "re", "its", "don", "doesn", "isn", "aren",
  "va", "rog", "te", "ma", "mi", "imi", "ne", "la", "de", "din", "pe", "cu", "si", "sau", "un", "una", "niste", "ce", "care", "este", "sunt",
  "aici", "acum", "azi", "astazi", "buna", "salut", "ziua", "multumesc", "mersi", "ceva", "tot", "toate", "puteti", "poti",
  "spune", "spuneti", "despre", "pentru", "lucruri",
  "magazin", "magazinul", "fel", "feluri", "da", "bine", "cel", "cea", "cele", "mai",
]);

const FILLER = new Set(FILLER_WORDS);
const PHRASES = Object.freeze([...CATALOGUE_QUESTIONS, ...PRODUCT_REQUESTS, ...CHEAPEST_QUESTIONS, ...PRICIEST_QUESTIONS]);

const saysPhrase = (tokens, phrase) => phrase.every((group) => group.some((word) => tokens.has(word)));

/**
 * A test for the words of this message that frame its question without naming
 * a product: filler, and the words of every phrase the message says.
 */
export function framingWords(tokens) {
  const said = new Set(PHRASES.filter((phrase) => saysPhrase(tokens, phrase)).flat(2));
  return (word) => FILLER.has(word) || said.has(word);
}

/** Whether the message says one of the phrases: a word from each group of it. */
export function saysAny(tokens, phrases) {
  return phrases.some((phrase) => saysPhrase(tokens, phrase));
}
