/**
 * The town notice board: a reason to look in each day, and a place where the square's merchants
 * are seen. Three things are pinned to it: today's notice (one of 31 written here, turned over
 * with the calendar date), the merchant houses whose doors are open right now (names from the
 * runtime directory only, world/houseDirectory.ts) and the next step of the Lost Seals quest.
 *
 * This file decides which notice is up, whether it has been read today, and how the open houses
 * read from where the player stands. Pure (node --test): types only are imported, and the maths
 * and the quest rules it needs are passed in, as world/guideEntries.ts does.
 */
import type { QuestRow, QuestState } from "./questFlow";

/** Where the browser remembers the day the notice was last opened (net/session.ts names its key the same way). */
export const NOTICE_STORAGE_KEY = "nervix.notices.v1";
/** The length every notice keeps to, in words. */
export const NOTICE_WORDS = Object.freeze({ min: 20, max: 45 });

/** The clerk's notices, one a day in this order. Rules for what may be written here: noticeBoard.test.ts. */
export const NOTICES: readonly string[] = Object.freeze([
  "The fountain's lowest tier has been scrubbed and the water runs clear again. Mind the wet paving on the south side until the sun has dried it, and thank the sweepers if you pass them.",
  "The keeper at the café with the teal awning asks that chairs go back where they were found. The pergola vines are in full leaf, so the shadiest seat is the one nearest the door.",
  "A reminder from the clerk's desk: the casino steps are swept each morning before the doors open. Please wipe your boots at the foot of the steps and leave the stone urns to the gardeners.",
  "Swallows are nesting in the street arch again. Walk under it quietly, look up past the banners, and you may count the nests along the ledge where the masons left their marks.",
  "The brass star of the compass rose has been polished. Stand on its centre, face the northern point, and the fountain lies straight ahead of you, with the casino steps beyond it.",
  "Newcomers ask the clerk where to begin. Begin at the fountain, then walk the arcade from its first arch to its last and read the small plaque on every pier as you go.",
  "One of the merchant houses on the square has a freshly painted signboard. If a door stands open, step in and say good day, since the keepers like to know who is walking past their windows.",
  "The aqueduct carried the hill water down without fault again this season. Listen at the fountain's rim on a quiet morning and you can hear it arrive before you see it.",
  "Lost property is kept at the clerk's desk under the arcade. The shelf holds one glove, a child's wooden boat found in the fountain basin, and a walking stick with a brass tip.",
  "The benches by the fountain have been mended and oiled. They are for sitting on as long as you like, and nobody on this square has ever been asked to move along.",
  "The gardeners have replanted the urns beside the casino steps. Please admire the bougainvillea with your eyes only, as a cutting taken now would leave a gap along the whole front.",
  "The first pot of the morning at the café belongs to the street sweepers, as it always has. Everyone else is welcome under the teal awning once the kettle has gone round again.",
  "Travellers looking for the Lost Seals of the City should speak to the guide and read the plaques. The clerk at the arcade knows nothing about where they went, and says so to everyone who asks.",
  "Children are hopping the eight points of the compass rose in order again, north first. Kindly walk around them, because a hop that is interrupted has to start from the beginning.",
  "The lamps under the arcade have been trimmed. If you find one dark between two arches, tell the clerk which pier it hangs from and it shall be seen to before dusk.",
  "The square is at its quietest just after dawn. Walk from the compass rose to the fountain then, and you can hear the water, the swallows and the café shutters and nothing else.",
  "Visitors are reminded that the paving between the fountain and the café is older than both. The dip in the middle was worn by carters, and it holds a puddle after rain.",
  "Each of the merchant houses keeps its own hours, and an open door is the only sign you need. The clerk's list on this board shows which doors are open as you read it.",
  "The banners on the street arch have been taken down, washed and hung again. Stand beneath them on a breezy day and you can hear the cloth snap like a sail.",
  "A carter's flask was left on the fountain's lowest tier. It has been filled and set on the rim, and its owner may collect it there without a word to anybody.",
  "The arcade is the driest walk on the square when it rains. Start under the cooper's arch, keep to the inner side, and you reach the merchant houses with dry shoulders.",
  "The café keeper has moved two chairs out from under the teal awning to catch the afternoon sun. Take either one, and do stay for the view of the fountain.",
  "The clerk has counted the casino steps and finds as many as before. The carpet at the top has been beaten, so please mind it if your boots are muddy.",
  "Water from the aqueduct is good to drink. Fill a flask at the fountain's lowest tier, which was cut wide on purpose so that nobody has to ask for help.",
  "The brass plaques beside the doors of the merchant houses have been polished. Each is blank on purpose, and each shows the face of whoever stops to read the signboard above it.",
  "If you have lost your way, the compass rose is the place to find it. Its long point runs north towards the fountain, and every other place is a short walk from there.",
  "Postcards of the square look best from the casino steps in the late light, with the fountain in the middle and the teal awning of the café showing behind the spray.",
  "The oldest vine on the café pergola has put out a new shoot. The keeper is proud of it and happy to point out which stem it grew from, if asked nicely.",
  "The clerk thanks whoever straightened the chairs under the arcade after the gale. Small kindnesses are noticed on this square, and they are written in the day book beside the weather.",
  "Mist came down from the hills along the aqueduct this morning and sat in the square until the sun had it cleared. The paving may be slick near the fountain basin.",
  "Before you leave the square today, stand a moment at the fountain and look back at the street arch you came in by. The clerk does this each evening and recommends it.",
]);

/** The board's own words, so the panel writes none of its own. */
export const NOTICE_COPY = Object.freeze({
  title: "Notices",
  today: "Today's notice",
  houses: "Open houses",
  errand: "Your errand",
  housesLoading: "The clerk is still walking the square to see which doors are open.",
  housesEmpty: "No merchant house has its door open just now. The square is yours to walk.",
  unread: "new today",
});

const DAY_MS = 86_400_000;

/** Whole days since the epoch in UTC; an unreadable date counts as day zero. */
function dayNumber(date: Date): number {
  const ms = date.getTime();
  return Number.isFinite(ms) ? Math.floor(ms / DAY_MS) : 0;
}

/** The calendar date in UTC, "2026-12-02": the same for everyone at the same moment. */
export function dayKey(date: Date): string {
  return new Date(dayNumber(date) * DAY_MS).toISOString().slice(0, 10);
}

export type Notice = Readonly<{ day: string; index: number; text: string }>;

/** The notice pinned up on this date: the next one each day, all 31 before one repeats. */
export function noticeFor(date: Date): Notice {
  const count = NOTICES.length;
  const index = ((dayNumber(date) % count) + count) % count;
  return Object.freeze({ day: dayKey(date), index, text: NOTICES[index] });
}

/** What to keep in storage once today's notice has been opened. */
export function readMark(date: Date): string {
  return dayKey(date);
}

/** True until today's notice has been opened today; anything else in storage counts as unread. */
export function isUnread(stored: string | null, date: Date): boolean {
  return stored !== readMark(date);
}

/** The part of a plaza door (scene/HouseDoors.tsx HouseDoor) the board reads; the label is the directory's name. */
export type BoardDoor = Readonly<{ id: string; label: string; position: readonly [x: number, y: number, z: number] }>;
export type OpenHouseRow = Readonly<{ id: string; name: string; where: string }>;

export interface OpenHousesInput {
  readonly doors: readonly BoardDoor[];
  readonly position: Readonly<{ x: number; z: number }>;
}

export interface OpenHousesTools {
  /** world/bearing.ts whereFrom. */
  readonly whereFrom: (distance: number, dx: number, dz: number) => string;
}

/** A name longer than this is cut short with an ellipsis: the directory is runtime data. */
export const HOUSE_NAME_MAX_CHARS = 60;
/** The board lists the nearest houses; the street itself shows the rest. */
export const MAX_OPEN_HOUSES = 12;

function tidyName(label: string): string {
  const name = label.trim().replace(/\s+/g, " ");
  return name.length > HOUSE_NAME_MAX_CHARS ? `${name.slice(0, HOUSE_NAME_MAX_CHARS - 1)}…` : name;
}

/** The open houses, nearest first, each with its runtime name and where it lies from the player. */
export function openHouseRows(input: OpenHousesInput, tools: OpenHousesTools): readonly OpenHouseRow[] {
  const { x, z } = input.position;
  const measured = input.doors
    .filter((door, i) => input.doors.findIndex((other) => other.id === door.id) === i)
    .map((door) => ({ door, name: tidyName(door.label), dx: door.position[0] - x, dz: door.position[2] - z }))
    .filter((row) => row.name !== "")
    .map((row) => ({ ...row, distance: Math.hypot(row.dx, row.dz) }));
  const nearest = [...measured].sort((a, b) => a.distance - b.distance).slice(0, MAX_OPEN_HOUSES);
  return Object.freeze(nearest.map((row) => Object.freeze({ id: row.door.id, name: row.name, where: tools.whereFrom(row.distance, row.dx, row.dz) })));
}

export interface ErrandTools {
  /** world/questFlow.ts questRows and QUEST_DONE_LINE. */
  readonly questRows: (quest: QuestState | null) => readonly QuestRow[];
  readonly doneLine: string;
}

/** The quest's next step in one line; null when the quest cannot be read (the board then leaves it off). */
export function errandLine(quest: QuestState | null, tools: ErrandTools): string | null {
  if (!quest) return null;
  if (quest.completed) return tools.doneLine;
  return tools.questRows(quest).find((row) => row.current)?.text ?? null;
}
