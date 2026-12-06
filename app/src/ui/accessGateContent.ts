/**
 * Pure showcase and access-tier content for the Nervix World first page (AccessGate).
 * Every image points to a real in-game or sculpted AV2 asset shipped under app/public/showcase/.
 * No runtime DOM/React imports so unit tests verify asset alignment directly with Node.
 */

export interface ShowcaseScene {
  readonly id: "plaza" | "cafe" | "casino";
  readonly tabLabel: string;
  readonly kicker: string;
  readonly title: string;
  readonly caption: string;
  readonly image: string;
  readonly alt: string;
}

export interface HeroShowcase {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly detail: string;
  readonly accent: string;
  readonly image: string;
  readonly alt: string;
}

export interface AccessTier {
  readonly id: "explore" | "browse" | "build";
  readonly step: string;
  readonly title: string;
  readonly body: string;
}

export interface WorldHighlight {
  readonly value: string;
  readonly label: string;
}

export interface SquareActivity {
  readonly id: "quest" | "guide" | "townsfolk" | "compass" | "journal" | "postcards" | "handbook";
  readonly title: string;
  readonly body: string;
  /** The source file (relative to app/src) that makes it real; the tests fail when it is gone. */
  readonly builtIn: string;
}

export const SHOWCASE_SCENES: readonly ShowcaseScene[] = Object.freeze([
  Object.freeze({
    id: "plaza",
    tabLabel: "Fountain Square",
    kicker: "Central District · Live WebGPU",
    title: "Fountain Square & Market Arcade",
    caption: "Walk sunlit fan-cobble rings beneath sandstone aqueducts, olive terraces, and glowing market awnings where avatars meet in real time.",
    image: "/showcase/plaza-hero.webp",
    alt: "Golden-hour view of Nervix World Fountain Square with carved sandstone fountain, Mediterranean market arcades, aqueduct, and olive trees",
  }),
  Object.freeze({
    id: "cafe",
    tabLabel: "Merchant Cafés",
    kicker: "Walk-In Commerce · Verified Houses",
    title: "Mediterranean Shops & AI Hosts",
    caption: "Step directly through shop arches into coffered walnut interiors, browse live merchant catalogues, and converse with each store's AI representative.",
    image: "/showcase/cafe-interior.webp",
    alt: "Inside a walk-in Mediterranean merchant café with sandstone ashlar walls, coffered timber ceiling, hanging brass lanterns, and an AI representative at the counter",
  }),
  Object.freeze({
    id: "casino",
    tabLabel: "OpenPoker Salon",
    kicker: "Social Venue · Grand Hall",
    title: "OpenPoker Grand Salon",
    caption: "Climb the crimson-carpeted steps into the vaulted salon, explore the mezzanine balcony, and gather at live social tables.",
    image: "/showcase/casino-salon.webp",
    alt: "Sunlit interior of the OpenPoker Grand Salon with royal-plum spade banner, roulette table, grand staircase, and upper mezzanine",
  }),
]);

export const HERO_CAST: readonly HeroShowcase[] = Object.freeze([
  Object.freeze({
    id: "a15_traveler",
    name: "Traveler",
    role: "Explorer",
    detail: "Teal shoulder cloak, olive-trimmed linen tunic, leather satchel & boots.",
    accent: "#2f7a76",
    image: "/showcase/hero-traveler.webp",
    alt: "3D sculpted Traveler hero wearing a teal embroidered shawl, sand tunic, and leather satchel",
  }),
  Object.freeze({
    id: "a13_merchant",
    name: "Merchant",
    role: "Guild Trader",
    detail: "Royal-plum embroidered coat, gold medallion belt, satchel & cream trousers.",
    accent: "#7a2c44",
    image: "/showcase/hero-merchant.webp",
    alt: "3D sculpted Merchant hero wearing a burgundy gold-trimmed coat and cream trousers",
  }),
  Object.freeze({
    id: "a14_cafe_keeper",
    name: "Café Keeper",
    role: "Café Host",
    detail: "Rolled cream linen sleeves, olive-leaf canvas apron, tucked towel & suspenders.",
    accent: "#3d6e68",
    image: "/showcase/hero-cafe-keeper.webp",
    alt: "3D sculpted Café Keeper hero wearing a rolled cream linen shirt and teal olive-embroidered apron",
  }),
  Object.freeze({
    id: "ref3_artisan",
    name: "Artisan",
    role: "Atelier",
    detail: "Terracotta embroidered dress, woven teal sash with tassels & cream underskirt.",
    accent: "#b55d35",
    image: "/showcase/hero-artisan.webp",
    alt: "3D sculpted Artisan hero wearing a terracotta embroidered dress, teal tasseled sash, and hip satchel",
  }),
]);

export const ACCESS_TIERS: readonly AccessTier[] = Object.freeze([
  Object.freeze({
    id: "explore",
    step: "01",
    title: "Free verified account",
    body: "Sign in with a 6-digit email code to walk Fountain Square, meet the city guide, switch between all four 3D heroes, and play the Lost Seals quest free.",
  }),
  Object.freeze({
    id: "browse",
    step: "02",
    title: "Completed profile (free)",
    body: "Choose your public display name inside the world to step inside verified businesses, browse live catalogues and offers, and talk with their AI hosts.",
  }),
  Object.freeze({
    id: "build",
    step: "03",
    title: "Merchant membership (monthly)",
    body: "Subscribe and verify your business to claim a district plot, build your own Mediterranean merchant house, and publish what you sell.",
  }),
]);

export const WORLD_HIGHLIGHTS: readonly WorldHighlight[] = Object.freeze([
  Object.freeze({ value: "4 Heroes", label: "Sculpted 3D hero cast" }),
  Object.freeze({ value: "WebGPU 3D", label: "Runs live in browser" }),
  Object.freeze({ value: "Verified", label: "Server-enforced houses" }),
]);

/**
 * What there is to do in the square today, for the landing page. Every entry is built and merged;
 * accessGateContent.test.ts pins each one to its code, so the page cannot promise what is not there.
 */
export const SQUARE_ACTIVITIES: readonly SquareActivity[] = Object.freeze([
  Object.freeze({
    id: "quest",
    title: "Recover the Lost Seals",
    body: "Find the fountain, consult the city guide, then recover three ceremonial seals around the square. A golden seal hovers where the next one waits, and nothing has to be bought to finish.",
    builtIn: "world/questFlow.ts",
  }),
  Object.freeze({
    id: "guide",
    title: "A guide who knows every stone",
    body: "Press G for the District guide: seven landmarks, each with a bearing from where you stand and a story to open. Finish the quest and every place has a second story to tell.",
    builtIn: "ui/GuidePanel.tsx",
  }),
  Object.freeze({
    id: "townsfolk",
    title: "Townsfolk with something to say",
    body: "Walk up to the people in the square and they speak, in captions: a greeting, a remark about the district, and a pointer towards wherever your quest leads next.",
    builtIn: "world/townsfolkLines.ts",
  }),
  Object.freeze({
    id: "compass",
    title: "A compass for the square",
    body: "A slim band at the top of the screen slides as you turn. It marks the landmarks around you and your quest's next stop, with the distance in metres.",
    builtIn: "ui/CompassStrip.tsx",
  }),
  Object.freeze({
    id: "journal",
    title: "A journal that remembers",
    body: "Every landmark you walk up to is added to your journal, with its story and the day you found it. It is kept with your account, so it is still there next time.",
    builtIn: "ui/JournalPanel.tsx",
  }),
  Object.freeze({
    id: "postcards",
    title: "Postcards from the square",
    body: "Press P for photo mode. The interface steps aside, you frame the view, and a captioned picture is saved to your own device. Nothing is uploaded anywhere.",
    builtIn: "ui/PostcardMode.tsx",
  }),
  Object.freeze({
    id: "handbook",
    title: "A handbook for travellers",
    body: "Controls, access levels, places, people, business houses and the quest, in one searchable panel in the side menu. Every statement in it is checked against the game itself.",
    builtIn: "ui/HandbookPanel.tsx",
  }),
]);

/**
 * The Market Corner's public page (#market, ui/MarketPublicPage.tsx): a link of its own under the
 * square's activities, not an eighth activity. Guests read the same notes as the in-world panel.
 */
export const MARKET_PAGE = Object.freeze({
  link: "Market Corner: today's free tips",
  linkNote: "Free market notes from SemeOS, with Fear & Greed and the BTC, ETH and SOL prices. Read them here with no sign-in.",
  title: "Market Corner: today's free tips",
  lead: "The notes shown on the big screen at the Market Corner on Fountain Square. Sign in and walk there to sit and watch.",
  close: "Back to Nervix World",
});
