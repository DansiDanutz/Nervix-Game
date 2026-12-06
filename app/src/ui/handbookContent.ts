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

/** The eleven headings, in the order the panel shows them. */
export const SECTION_TITLES = Object.freeze([
  "Getting around",
  "Who can do what",
  "Places in District 01",
  "Meeting people",
  "Opening a business house",
  "The Lost Seals of the City",
  "Around the square",
  "The Market Corner",
  "Keepsakes",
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
    "Inside the casino: two poker tables to sit at, a roulette table that is only furniture, slot machines along the walls (decoration, nothing to wager) and a tournament desk. In the right alcove is the door to an independent merchant's house. Taking a seat opens the table app in its own window; closing it puts you back at that seat."],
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

const SQUARE = section("square", "Around the square", "Fountain Square has more to it than doors and seals. These are the small things people do there between errands, and none of them costs anything.", [
  ["emotes", "Emotes",
    "Press `1` for Wave, `2` for Bow, `3` for Cheer or `4` for Thank you. Without the keys, press the Emote button at the end of the chat row and pick one from the row that opens; a pick or `Esc` closes it again. The server passes the emote to everyone in your place, you included, and a short caption such as waves or bows shows over your head for a couple of seconds. There is no sound and no animation, only the words, so a bow at the café door is as quiet as a nod. If the row says “Nobody can see you here right now.”, you are offline or not yet in a room, and nothing is sent. Press several in quick succession and it asks you to wait a moment before the next. If you hide your name, the others see the caption over Anonymous. A wave is the kindest way to greet someone who has just walked in, and a thank you to a stranger who showed you the way is never wasted."],
  ["walks", "Walking tours",
    "Three walks are written up like leaflets: The Water's Way follows the water back towards the hills, The Trader's Round crosses the square as a trader would, and A Stonecutter's Eye looks at the stone as the masons saw it. Each strings four or five landmarks together in an order you can walk. Open the Town map with `M`, find the Walks list and press Start. A card beside the map tells you where to make your way next. When you arrive, the passage for that stop is read where you stand, and Next stop sends you on; at the last stop the card offers Close and the walk is marked Walked. Walk again takes it once more, and End walk stops it whenever you like. If the map asks you to take a few steps first, do so: a walk can start once you have set out across the square. While you are signed in, your browser remembers the walks you have finished. Nothing is sent anywhere, and nothing is granted for them. Take A Stonecutter's Eye slowly: the stone is the point of it."],
  ["wish", "A wish at the fountain",
    "Read the fountain's plaque and its card carries one more button: Make a wish. Press it and the town answers with a line: something the water does, or the square, or someone passing by. The fountain keeps one wish a day in each browser, so the answer stays the same until the date turns over. A wish gives nothing, takes nothing and changes nothing in the game, and the server is not told. It is there because people have always stood at fountains and hoped. Come back tomorrow for a fresh wish and, most likely, a different answer. Read the plaque's second paragraph before you wish: it tells you where the coins in the basin end up."],
  ["townsfolk", "The townsfolk",
    "The people strolling the square are townsfolk, and each is one of four kinds: a Merchant, a Traveller, a Café keeper or an Artisan. Walk up close to one and they say a line in a caption bubble over their head, with no voice: a greeting first, then remarks about the district. Only one speaks at a time, the nearest first, and each rests for a while before saying more, so step away and come back later for something new. Nobody speaks until you have moved off the spot where you arrived. While the quest is waiting on you, a passer-by may point the way to the place it wants next. Listen to all four kinds: the tally in your Journal notes each one you have heard."],
  ["notices", "The notice board",
    "Notices, in the menu, is the square's board. Today's notice is one of 31 short notes from the clerk, turned over with the calendar, and it is marked new today until you open it; your browser remembers that you have. The notes are small news of the square: repairs, gardens, swallows and lost property. Many of them name a landmark, so a notice is also a gentle hint about where to walk next. Under it, Open houses lists the merchant houses whose doors stand open right now, nearest first, with where each lies from you. While the quest has a step to go, Your errand repeats it, so the board doubles as a reminder when you come back after a break. Look in when you arrive each day: the note is never the same two days running."],
]);

const MARKET_CORNER = section("market-corner", "The Market Corner", "The Market Corner is an open-air spot at the east end of the arrival street on Fountain Square. Four stools face a big screen that shows free market notes written by SemeOS: trading tips, the Fear & Greed reading, and BTC, ETH and SOL.", [
  ["read", "Sitting down and reading",
    "Walk up to a stool and press `E` (on a phone, tap Take a seat) to sit; the screen is in front of you. Press `E` or click the screen to open the full notes in a panel, and press `Esc` to close it. The tips are new every 12 hours, when SemeOS writes them, and the market readings refresh every 4 hours. These are free notes for learning and are not financial advice. Trading can lose you money, so do your own research."],
  ["guests", "Reading without an account",
    "Guests can read the same notes with no sign-in: the landing page has a Market Corner link to a public page that shows them. The corner is a first draft. If the project reaches 1000 stars on GitHub, it will get a proper room."],
]);

const KEEPSAKES = section("keepsakes", "Keepsakes", "Three things keep a record of your time in the town. They are keepsakes and nothing more: nothing is granted for them, and they unlock nothing.", [
  ["journal", "The journal",
    "Journal, in the menu, lists the landmarks of District 01. Walk up to one and it is added, with a short notice that says so and the date beside it in the list; those you have still to find read Not found yet. The list is kept with your account, so it is there on your next visit, on this device or another. That needs you signed in: signed out, the panel asks you to sign in to keep a journal, and you can sign in from the same menu. The journal fills itself as you walk, so the guide's bearings and the quest are the quickest way to round it out."],
  ["postcards", "Postcards",
    "Press `P`, or Postcard (P) in the menu, to frame a picture. The HUD, the hints, the chat and the side column step aside, while walking and looking still work, so you can move until the view is right. Save postcard draws the picture with a caption band under it, naming where you stand and ending in Nervix World, and your browser downloads it as a file. Inside a house or the casino, the caption names that place instead of the square. Done, `P` again or `Esc` puts everything back. The picture is made on your own machine and never leaves your browser: nothing is uploaded, and nobody sees it unless you send the file yourself. Stand at a landmark before you save, and its name joins the caption."],
  ["tally", "The tally",
    "The Tally sits inside the Journal and keeps five lines: landmarks visited, plaques read, townsfolk heard, distance walked and postcards saved. A line earns a short written title when you reach it: Knows the square for every landmark, Well-read for every plaque, Good listener for every kind of townsfolk, Stretched your legs at 500 m, Seasoned walker at 2 km and Wayfarer at 5 km, then Keen eye for your first postcard and Album keeper for your fifth. Distance counts only the steps you take on the square; taking a seat or changing place adds nothing. When a line earns its title, a short notice reads New in your tally. Your browser keeps the tally for the account you are signed in with, and the server never hears of it, so the titles are words on the page and nothing more. The plaques line lists the plaques you have still to read, which makes Well-read the easiest title to finish on purpose."],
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
  sections: Object.freeze([GETTING_AROUND, ACCESS, PLACES, PEOPLE, BUSINESS, QUEST, SQUARE, MARKET_CORNER, KEEPSAKES, QUESTIONS, GLOSSARY]),
});
