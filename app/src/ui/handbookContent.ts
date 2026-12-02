/**
 * The Traveller's Handbook (W3): what a new player needs to know, as frozen
 * data. Every statement here describes the game as built; the facts that can
 * be read back out of the code are pinned in handbookContent.test.ts, so a
 * change to the game fails a test until this text is rewritten to match.
 *
 * A key name is written between backticks (`W`): the panel renders it as
 * <kbd>, and the search and the word count ignore the marks (handbookModel.ts).
 * No runtime imports: `node --test` loads this file as is.
 */

export interface HandbookEntry {
  /** Unique in the handbook and prefixed with its section's id; used as an element id. */
  readonly id: string;
  /** A sub-heading, a question or a glossary term. */
  readonly title: string;
  readonly body: string;
}

export interface HandbookSection {
  readonly id: string;
  readonly title: string;
  /** A lead paragraph, or null: never an empty string. */
  readonly intro: string | null;
  readonly entries: readonly HandbookEntry[];
}

export interface Handbook {
  readonly title: string;
  readonly sections: readonly HandbookSection[];
}

/** The server's access levels in rank order (server/src/entitlement.mjs LEVELS). */
export const ACCESS_LEVELS = Object.freeze(["signed_out", "explore", "browse", "build"] as const);

/** The eight headings, in the order the panel shows them. */
export const SECTION_TITLES = Object.freeze([
  "Getting around",
  "Who can do what",
  "Places in District 01",
  "Meeting people",
  "Opening a business house",
  "The Lost Seals of the City",
  "Questions people ask",
  "Glossary",
] as const);

type EntryText = readonly [id: string, title: string, body: string];

/** Entry ids are written without their section prefix and get it here. */
function section(id: string, title: (typeof SECTION_TITLES)[number], intro: string | null, entries: readonly EntryText[]): HandbookSection {
  return Object.freeze({
    id,
    title,
    intro,
    entries: Object.freeze(entries.map(([entryId, entryTitle, body]) => Object.freeze({ id: `${id}-${entryId}`, title: entryTitle, body }))),
  });
}

const GETTING_AROUND = section("getting-around", "Getting around", "Keyboard and mouse, or touch.", [
  ["walk", "Walking and running",
    "Hold `W`, `A`, `S` or `D`, or the arrow keys, to walk, and `Shift` as well to run. Typing in a field never moves you."],
  ["turn", "Turning and looking",
    "Hold `Q` to turn left and `R` to turn right, or drag on the world to look around. While you walk forward the mouse also steers, unless you switch that off under Controls and accessibility."],
  ["zoom", "Zoom",
    "Scroll down over the world to pull the camera back, up to move closer. `Z` or a double-click resets the zoom, and each new place starts at normal zoom."],
  ["doors", "Doors, seats and seals",
    "Near a door a prompt names it: press `E` or `Enter`, or click the door. The same keys take a free seat at a casino poker table. Where a seal can be recovered the prompt is a button: press `E`, or tap or click it. With a door also in reach, `E` takes the door."],
  ["guide-chat", "Guide and chat",
    "`G` opens and closes the district guide, which on the square lists the seven landmarks with a bearing from where you stand, such as 25 m south-west. `T` moves the cursor to the chat box, where `Enter` sends your line and `Esc` leaves without sending."],
  ["square", "Things to do on the square",
    "At a landmark the prompt offers its plaque: press `F`, or the prompt's button, to read the story and a second paragraph of lore, and `Esc` to put it away. `M`, or Town map in the menu, opens a map of the square with the landmarks, the open doors, the quest's next place and where you stand. Walk up to the town guide for a tip, and press `E` for the next one. Notices, in the menu, pins up a different note each day and lists the Open houses, nearest first."],
  ["escape", "What Esc does",
    "`Esc` closes the open menu or panel first. Otherwise it closes the guide and, inside a building, returns you to the plaza; at a poker table it leaves the table."],
  ["touch", "Touch screens",
    "The on-screen pad has four direction buttons, two turn buttons and a Run switch. An Enter or Exit button appears when a door is in reach. Drag one finger to look; pinch with two to zoom."],
]);

const ACCESS = section("access", "Who can do what", "The server gives every visitor one of four access levels and checks it on every request.", [
  ["signed-out", "Signed out (signed_out)",
    "You can only read the welcome page. Entering needs an account: an email address, confirmed with a six-digit code."],
  ["explore", "Explorer (explore)",
    "A new account starts here. You can walk the square, chat, change your appearance and follow the quest, but business doors stay shut."],
  ["browse", "Completed account (browse)",
    "A display name of 2 to 40 characters finishes your profile. You can then enter shops and the casino, read listings and talk to a merchant's assistant."],
  ["build", "Subscriber (build)",
    "An active merchant membership, or its free first month, lets you hold a plot and draft a house. Opening it also needs an approved Business Passport."],
]);

const PLACES = section("places", "Places in District 01", "District 01 is the one district built so far: Fountain Square and its street. The district guide lists its seven landmarks, each with a bearing and a story; stand at one and a prompt names it.", [
  ["compass-rose", "The Compass Rose",
    "The eight-pointed star in the paving where every visit begins. The fountain lies west of it."],
  ["fountain", "The Fountain",
    "Three stone tiers of water at the middle of the square. Reaching it is the first step of the quest."],
  ["cafe", "The Café",
    "A terrace under a teal awning on the south side of the square. Its door does not open for players yet; the second seal is recovered here. Café is also one of the four interiors an owner can choose."],
  ["casino", "The Casino Steps",
    "Red carpet and tall doors on the north side: OpenPoker, the platform's own building. Its prompt reads Enter OpenPlayers Casino, and going in needs a completed profile. The third seal is recovered on the steps."],
  ["arcade", "The Merchants' Arcade",
    "A long row of arches with lanterns and shop awnings, west of the café. Its plots are where verified merchants open their houses, and the first seal is recovered here."],
  ["merchant-house", "The Merchant's House",
    "The door with a signboard beside the arrival street, today a fixture merchant keeps it. A house belongs to one merchant and shows its name, welcome and listings as you enter."],
  ["street-arch", "The West Arch",
    "The bannered arch at the far west end of the street, as far as you can walk. Beyond it you can see a hillside village, cypresses and the aqueduct, but not reach them."],
  ["salon", "The Grand Salon",
    "Inside the casino: two poker tables to sit at, a roulette table that is only furniture and, in the right alcove, the door to an independent merchant's house. Taking a seat opens the table app in its own window; closing it returns you to the street."],
]);

const PEOPLE = section("people", "Meeting people", null, [
  ["presence", "Presence",
    "You see only the players in your own place: the square, the salon and each house are separate rooms. They receive your shown name, appearance and position, never your email address or account id."],
  ["chat", "Place chat",
    "A line goes to everyone in your place and nowhere else. It is 140 characters at most; links and deny-listed words are refused, and after three quick lines you can send one every two seconds. The server keeps no history; your screen holds the last 30 lines until you change place."],
  ["assistant", "A merchant's assistant",
    "Inside a house, the Talk button opens a conversation with that merchant's assistant. Replies are text captions, with no voice. It is private to you, and the server stores it so it can continue."],
  ["privacy", "Privacy settings",
    "Privacy in the menu has two switches. Hide my name shows you as Anonymous above your character and in chat. Go anonymous also gives you a different look on each visit."],
]);

const BUSINESS = section("business", "Opening a business house", null, [
  ["membership", "Membership",
    "Membership in the menu lists the server's plans and prices: Free, Creator, Merchant and Both. Merchant and Both unlock building, but a membership alone never opens a house."],
  ["verified", "Verified merchant",
    "An admin verifies a merchant, normally by approving its Business Passport. Only the verified owner can edit an open house."],
  ["deed", "The deed",
    "Build a shop in the menu has five steps: Choose your plot, Name your shop, Pick the interior, Write a welcome, Open your shop. A plot hold is temporary, and the last step stays locked until the server finds nothing missing."],
  ["passport", "Business Passport",
    "The passport is three checks the server runs itself: a NervixPay merchant account, proof that you control your website, and one priced, described listing. An admin then approves or rejects it."],
  ["owner", "What an owner can edit",
    "In your own open house, Customise your house edits the welcome, decor theme, accent colour, website link, featured listings and each listing's name, price, category and display slot."],
  ["demo", "In the public demo",
    "Live payments are off. Orders, membership checkout and every Business Passport and deed step are disabled, so no shop can open there. Walking, chat, the quest, appearance and privacy all work."],
]);

const QUEST = section("quest", "The Lost Seals of the City", "The city has one quest. The server defines its five steps and three seals and decides what counts; this is how you play it.", [
  ["steps", "The five steps",
    "The quest card lists them in order: Find the fountain in Fountain Square; Consult the city guide (press `G`); Recover the seal in the Merchant Quarter; Recover the seal at the café; Recover the seal on the casino steps."],
  ["fountain", "Step 1: the fountain",
    "From the Compass Rose walk west until the prompt names The Fountain. Standing at it completes the step."],
  ["guide", "Step 2: the city guide",
    "The town guide east of The Compass Rose only gives tips: the district guide is the city guide. Open it with `G` or from the menu while you are on the square."],
  ["seals", "Steps 3 to 5: the seals",
    "The seals wait at The Merchants' Arcade, then The Café, then The Casino Steps. Stand at the landmark and the prompt becomes a button: `E`, a tap or a click recovers the seal, and its own line shows for a few seconds."],
  ["locked", "Locked seals",
    "A seal stays locked until the quest reaches its step, so the three come in that order. Until then the prompt only offers the landmark's story."],
  ["progress", "Your progress",
    "Progress is saved to your account on the server. The quest chip counts your seals out of three; all three complete the quest."],
]);

const QUESTIONS = section("questions", "Questions people ask", null, [
  ["free", "Is it free?",
    "Yes. An account, walking, chat, the quest and browsing shops cost nothing. Only the paid memberships have a price."],
  ["wallet", "Do I need a wallet?",
    "No. You sign in with an email address and a six-digit code; nothing in the game asks for a wallet."],
  ["seen", "Can others see me?",
    "Players in your place see your character, your name and where you walk. Privacy in the menu can hide the name."],
  ["shop", "Why can't I enter a shop?",
    "Every building needs a completed profile. Without a display name, the Finish your profile card opens at the door; save a name and you go in."],
  ["phone-run", "How do I run on a phone?",
    "Tap Run on the touch pad. It is a switch, not a hold: it stays on until tapped again."],
  ["chat-stored", "Is my chat stored?",
    "Place chat is not: the server passes each line on and keeps nothing. A conversation with a merchant's assistant is stored, for you alone."],
  ["open-source", "What is open source here?",
    "All the code: client, server and Blender scripts are under AGPL-3.0. Art assets are licensed separately. The corner badge links to the repository."],
  ["buy", "Can I buy things in a shop?",
    "Not inside a house: listings there are for browsing only, and nothing is purchased."],
  ["look", "How do I change how I look?",
    "Open Appearance in the menu, choose a body, or colours for the classic body, and save."],
  ["chat-refused", "Why did my chat line not send?",
    "It was empty, over 140 characters, held a link or a refused word, or came too soon after your last ones. A notice above the chat box says which."],
  ["find-place", "How do I find a place?",
    "Press `G`. The guide gives each landmark's distance and compass direction from where you stand, and marks the one the quest wants next."],
  ["to-do", "What is there to do?",
    "Follow the quest, read the plaque at each of the seven landmarks, ask the town guide for tips, check the day's notice, walk into the open houses and talk to their merchants, and save a postcard of what you find."],
  ["seal-locked", "Why can't I take a seal yet?",
    "Seals unlock in order: the fountain, the guide, then the arcade's seal before the café's, and the café's before the casino's."],
  ["leave", "How do I leave a building?",
    "Press `Esc`, or walk to the exit and press `E`. On touch, use the Exit button."],
  ["slow", "The picture is slow. What can I do?",
    "Open Controls and accessibility and lower Graphics quality. On Auto the game picks a tier and lowers it if the frame rate drops."],
]);

const GLOSSARY = section("glossary", "Glossary", null, [
  ["district", "District", "A part of the city with its own streets, plots and presence rooms."],
  ["place", "Place", "One room for presence and chat: the plaza, the salon or a single house."],
  ["landmark", "Landmark", "One of the seven named places of District 01 that the district guide lists."],
  ["plot", "Plot", "A numbered spot on the street where one merchant house can stand."],
  ["deed", "Deed", "The five-step flow from a free plot to an open shop."],
  ["business-passport", "Business Passport", "The server-checked proof a merchant needs before a house opens."],
  ["verified-merchant", "Verified merchant", "A merchant an admin has approved, who can then edit and open a house."],
  ["membership", "Membership", "A monthly plan; Merchant and Both raise your access level to build."],
  ["access-level", "Access level", "What the server lets you do: signed_out, explore, browse or build."],
  ["listing", "Listing", "One product or service shown in a house, with a name, price, category and display slot."],
  ["seal", "Seal", "One of the three ceremonial seals the quest asks you to recover."],
  ["salon", "Salon", "The main hall of the OpenPoker casino, and the name of one house interior."],
  ["presence", "Presence", "The live view of who else is in your place."],
  ["quality-tier", "Quality tier", "One of four graphics settings: Ultra, High, Medium or Low."],
  ["public-demo", "Public demo", "The copy of the game open to the internet, with payments, passports and deeds off."],
]);

export const HANDBOOK: Handbook = Object.freeze({
  title: "Traveller's Handbook",
  sections: Object.freeze([GETTING_AROUND, ACCESS, PLACES, PEOPLE, BUSINESS, QUEST, QUESTIONS, GLOSSARY]),
});
