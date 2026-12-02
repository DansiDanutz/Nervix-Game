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
    title: "Signed-up free account",
    body: "Walk and explore the public streets, meet the city guide, choose your 3D hero, and play the adventure.",
  }),
  Object.freeze({
    id: "browse",
    step: "02",
    title: "Completed account",
    body: "Step inside verified businesses, browse their catalogues and offers, and talk with their AI employees.",
  }),
  Object.freeze({
    id: "build",
    step: "03",
    title: "Active monthly subscriber",
    body: "Claim a plot, build your own Mediterranean merchant house, and publish what you actually sell.",
  }),
]);

export const WORLD_HIGHLIGHTS: readonly WorldHighlight[] = Object.freeze([
  Object.freeze({ value: "4 Heroes", label: "Sculpted 3D AV2 cast" }),
  Object.freeze({ value: "WebGPU 3D", label: "Runs live in browser" }),
  Object.freeze({ value: "Verified", label: "Server-enforced houses" }),
]);
