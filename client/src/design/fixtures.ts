/**
 * Shared launch dataset for the visual exploration.
 * Every concept renders exactly this data so differences in content never influence the comparison.
 *
 * `source: "real"` = taken from existing Enamorado data. `source: "fixture"` = local development
 * placeholder written for this exploration. Nothing here is production data.
 */

export type Source = "real" | "fixture";

export interface Person {
  id: string;
  name: string;
  role: string;
  bio: string;
  source: Source;
}

export interface Recording {
  id: string; // permalink slug, also the archive number
  number: number; // chronological archive number, 1 = oldest
  kind: "resident" | "guest" | "community";
  title: string;
  presenter: string;
  date: string; // ISO date
  durationSec: number;
  genre: string;
  note: string; // personal note from the selector
  description: string;
  tracklist: { artist: string; title: string; at: number }[];
  artwork?: string; // real artwork path; otherwise a fixture image id is used
  fixtureImage: string;
  relatedArticle?: string; // article slug
  audioUrl?: string; // real audio, when you supply a mix file
  source: Source;
}

export interface Broadcast {
  id: string;
  programme: string;
  presenter: string;
  start: string; // ISO with offset (station time, America/Chicago)
  end: string;
  note?: string;
}

export interface Block {
  type: "p" | "h" | "quote" | "image" | "qa-q" | "qa-a";
  text?: string;
  image?: string;
  caption?: string;
  wide?: boolean;
}

export interface Article {
  slug: string;
  kind: "Interview" | "Essay" | "Photography";
  title: string;
  deck: string;
  authors: { role: string; name: string }[];
  date: string;
  readingMinutes: number;
  heroImage: string;
  heroCaption: string;
  body: Block[];
  companion?: string; // recording id
  related: string[]; // recording ids / article slugs
  source: Source;
}

export const station = {
  name: "Enamorado Radio",
  place: "San Antonio, TX",
  tzLabel: "CT",
  tz: "America/Chicago",
};

// Fixed so every screenshot is identical. Only content.ts moves it, for your own content or the quiet mode.
export let NOW = "2026-12-21T12:40:00-06:00";
export const setNow = (iso: string) => { NOW = iso; };

export const live = {
  programme: "Midday Selections",
  presenter: "Marisol Vega",
  start: "2026-12-21T12:00:00-06:00",
  end: "2026-12-21T14:00:00-06:00",
  nowPlaying: { artist: "Fixture Artist", title: "Fixture Track (Edit)" },
  source: "fixture" as Source,
};

export const upcoming: Broadcast[] = [
  { id: "b1", programme: "Evening Selections", presenter: "jarrad", start: "2026-12-22T20:00:00-06:00", end: "2026-12-22T22:00:00-06:00", note: "2good4radio.fm" },
  { id: "b2", programme: "Guest Hour", presenter: "Marisol Vega", start: "2026-12-23T18:00:00-06:00", end: "2026-12-23T19:00:00-06:00" },
  { id: "b3", programme: "Midday Selections", presenter: "Marisol Vega", start: "2026-12-26T14:00:00-06:00", end: "2026-12-26T16:00:00-06:00" },
];

export const residents: Person[] = [
  { id: "jarrad", name: "jarrad", role: "Resident · 2good4radio.fm", bio: "just playing what i want 2 hear.", source: "real" },
  { id: "marisol-vega", name: "Marisol Vega", role: "Resident · Midday Selections", bio: "Fixture resident. Records, cassettes and requests from the neighbourhood, played in the order they were found.", source: "fixture" },
];

export const recordings: Recording[] = [
  {
    id: "001", number: 1, kind: "resident", title: "Enamorado Radio Vol. 1", presenter: "Enamorado Radio",
    date: "2025-10-25", durationSec: 36 * 60, genre: "Mixed",
    note: "The first one we put out. Rough edges left in on purpose.",
    description: "The station's first archived broadcast.",
    tracklist: [
      { artist: "Fixture Artist A", title: "Opening Theme", at: 0 },
      { artist: "Fixture Artist B", title: "Second Track", at: 412 },
      { artist: "Fixture Artist C", title: "Third Track", at: 1130 },
    ],
    artwork: "/artwork/enamorado-radio-tails.jpg", fixtureImage: "p2", source: "real",
  },
  {
    id: "002", number: 2, kind: "community", title: "Garage Tape No. 4", presenter: "@tonyfixture",
    date: "2026-04-18", durationSec: 47 * 60 + 5, genre: "Cumbia / Psych",
    note: "Submitted from a one-car garage on the west side; the hiss is the point.",
    description: "Community mix. Cassette-sourced cumbia and psychedelic edits.",
    tracklist: [{ artist: "Fixture Artist D", title: "Tape Side A", at: 0 }, { artist: "Fixture Artist E", title: "Tape Side B", at: 1480 }],
    fixtureImage: "p3", source: "fixture",
  },
  {
    id: "003", number: 3, kind: "community", title: "Rain Sets, Part Two", presenter: "@nightwatchfixture",
    date: "2026-07-02", durationSec: 58 * 60 + 12, genre: "Ambient / Dub",
    note: "Made for the week it never stopped raining. Best at low volume.",
    description: "Community mix of slow dub and field recordings.",
    tracklist: [{ artist: "Fixture Artist F", title: "Slow Water", at: 0 }, { artist: "Fixture Artist G", title: "Basement Echo", at: 2100 }],
    fixtureImage: "p4", source: "fixture",
  },
  {
    id: "004", number: 4, kind: "resident", title: "Midday Selections, 08 Nov", presenter: "Marisol Vega",
    date: "2026-11-08", durationSec: 120 * 60, genre: "Soul / Latin",
    note: "A request show. Everything in here was asked for by someone on the chat.",
    description: "Two hours of requests: soul, boogaloo and Tejano deep cuts.",
    tracklist: [
      { artist: "Fixture Artist H", title: "Request One", at: 0 },
      { artist: "Fixture Artist I", title: "Request Two", at: 540 },
      { artist: "Fixture Artist J", title: "Request Three", at: 1320 },
      { artist: "Fixture Artist K", title: "Request Four", at: 2460 },
    ],
    fixtureImage: "p5", relatedArticle: "the-room-with-the-records", source: "fixture",
  },
  {
    id: "005", number: 5, kind: "community", title: "Late Bus Home", presenter: "@sondefixture",
    date: "2026-11-29", durationSec: 42 * 60 + 17, genre: "House / Electro",
    note: "Written on the 4:10 bus, mixed on a borrowed laptop.",
    description: "Community mix. Warm house, light on drums.",
    tracklist: [{ artist: "Fixture Artist L", title: "Transfer", at: 0 }, { artist: "Fixture Artist M", title: "Last Stop", at: 1260 }],
    fixtureImage: "p6", source: "fixture",
  },
  {
    id: "006", number: 6, kind: "guest", title: "Guest Hour with Ines Calderon", presenter: "Ines Calderon",
    date: "2026-12-12", durationSec: 60 * 60, genre: "Folk / Experimental",
    note: "Ines brought a bag of records she says she has never played out loud before.",
    description: "A guest hour recorded in the studio, with the interview featured in the issue.",
    tracklist: [
      { artist: "Fixture Artist N", title: "First Record", at: 0 },
      { artist: "Fixture Artist O", title: "Second Record", at: 900 },
      { artist: "Fixture Artist P", title: "Third Record", at: 2300 },
    ],
    fixtureImage: "p1", relatedArticle: "ines-calderon-in-conversation", source: "fixture",
  },
];

const lorem = {
  q1: "Where did the project start?",
  a1: "In a spare room, honestly. I had a stack of tapes from relatives and no way to play them for anyone, so I started describing them out loud.",
  q2: "How does the city sit inside the music?",
  a2: "It's in the gaps. You hear the traffic, a neighbour's radio through the wall. I stopped trying to edit that out a long time ago.",
  q3: "What are you listening to when you aren't working?",
  a3: "Mostly nothing. I leave the window open and let whatever's outside be the record.",
  q4: "What would you tell someone starting out?",
  a4: "Make the thing you'd want to find in a shop, and then leave it somewhere a stranger can find it.",
};

export const articles: Article[] = [
  {
    slug: "ines-calderon-in-conversation",
    kind: "Interview",
    title: "Ines Calderon, in her own time",
    deck: "A musician who records at home talks about tape, neighbours and why she rarely plays out.",
    authors: [{ role: "Words", name: "Dev Fixture Writer" }, { role: "Photography", name: "Dev Fixture Photographer" }],
    date: "2026-12-14", readingMinutes: 7,
    heroImage: "h1", heroCaption: "Fixture photograph, 3:2. Replace with a documentary portrait.",
    body: [
      { type: "p", text: "Ines Calderon works in a converted back bedroom. A cassette recorder sits on a card table beside a window that faces the street, and she says the room has a sound she has never managed to record anywhere else." },
      { type: "p", text: "She visited the station in December to guest on the radio and to talk about the tapes she has accumulated over fifteen years. This is an edited version of that conversation." },
      { type: "qa-q", text: lorem.q1 }, { type: "qa-a", text: lorem.a1 },
      { type: "image", image: "h2", caption: "Fixture photograph. The card table and recorder by the window.", wide: true },
      { type: "qa-q", text: lorem.q2 }, { type: "qa-a", text: lorem.a2 },
      { type: "quote", text: "It's in the gaps. You hear the traffic, a neighbour's radio through the wall." },
      { type: "qa-q", text: lorem.q3 }, { type: "qa-a", text: lorem.a3 },
      { type: "qa-q", text: lorem.q4 }, { type: "qa-a", text: lorem.a4 },
    ],
    companion: "006", related: ["006", "the-room-with-the-records"], source: "fixture",
  },
  {
    slug: "the-room-with-the-records",
    kind: "Essay",
    title: "The room with the records",
    deck: "On requests, shared shelves and what a small station owes the people who call in.",
    authors: [{ role: "Words", name: "Dev Fixture Writer" }],
    date: "2026-12-07", readingMinutes: 5,
    heroImage: "h3", heroCaption: "Fixture photograph, 3:2.",
    body: [
      { type: "p", text: "There is a point in every request show where the shelf runs out and the room has to decide what it is. The people who write in rarely ask for the famous record. They ask for the one they heard once, in someone else's car." },
      { type: "p", text: "A small station is mostly a promise to keep answering. The catalogue grows by being asked for things, and every answer teaches the next listener what is allowed to be asked." },
      { type: "h", text: "What the shelf remembers" },
      { type: "p", text: "Shelves keep the order of their last tenant. A record filed under the wrong letter in 2019 is still filed there, and the habit of looking in the wrong place has become the catalogue's own logic." },
      { type: "quote", text: "The catalogue grows by being asked for things." },
      { type: "p", text: "The useful question for a station of this size is not how to grow, but what it would cost to keep a shelf this honest as it gets longer." },
    ],
    companion: "004", related: ["004", "ines-calderon-in-conversation"], source: "fixture",
  },
  {
    slug: "westside-after-dark",
    kind: "Photography",
    title: "Westside, after dark",
    deck: "Six photographs of the neighbourhood after the shops close.",
    authors: [{ role: "Photography", name: "Dev Fixture Photographer" }, { role: "Words", name: "Dev Fixture Writer" }],
    date: "2026-12-01", readingMinutes: 3,
    heroImage: "h4", heroCaption: "Fixture photograph, 3:2.",
    body: [
      { type: "p", text: "Taken over four evenings in November on a medium-format film camera, these frames follow a single route from the bus stop to the radio studio." },
      { type: "image", image: "h5", caption: "1. Fixture photograph. The bus shelter at closing time.", wide: true },
      { type: "image", image: "h6", caption: "2. Fixture photograph. A shuttered record shop window.", wide: false },
      { type: "image", image: "h2", caption: "3. Fixture photograph. Stairs to the studio.", wide: false },
      { type: "p", text: "The route is walkable in twenty minutes. Taking the photographs took four nights." },
    ],
    companion: "005", related: ["005", "003"], source: "fixture",
  },
];

export const album = {
  artist: "Fixture Artist Q",
  title: "A Fixture Record",
  year: 2026,
  label: "Fixture Label",
  note: "This week's recommendation: unhurried, close-miked and better than it has any right to be.",
  image: "p1",
  source: "fixture" as Source,
};

export const issue = {
  number: "001",
  date: "2026-12-14",
  contents: [
    { slug: "ines-calderon-in-conversation", page: "Interview" },
    { slug: "the-room-with-the-records", page: "Essay" },
    { slug: "westside-after-dark", page: "Photography" },
  ],
};

// ── helpers ──────────────────────────────────────────────────────────────────
export const byId = (id: string) => recordings.find(r => r.id === id);
export const articleBySlug = (slug: string) => articles.find(a => a.slug === slug);
export const residentByName = (name: string) => residents.find(r => r.name === name);

const tf = (tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: tz, ...o });

export const fmtTime = (iso: string) =>
  tf(station.tz, { hour: "numeric", minute: "2-digit", hour12: false }).format(new Date(iso));
export const fmtRange = (a: string, b: string) => (a === b ? "All day" : `${fmtTime(a)}–${fmtTime(b)}`);
export const fmtWeekday = (iso: string) => tf(station.tz, { weekday: "long" }).format(new Date(iso));
export const fmtWeekdayShort = (iso: string) => tf(station.tz, { weekday: "short" }).format(new Date(iso));
/** A bare YYYY-MM-DD parses as UTC midnight (the previous evening in Central time), so anchor it at noon. */
const calendarDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
export const fmtDayMonth = (iso: string) => {
  const d = tf(station.tz, { day: "2-digit", month: "2-digit" }).formatToParts(calendarDate(iso));
  const g = (t: string) => d.find(p => p.type === t)!.value;
  return `${g("day")}.${g("month")}`;
};
export const fmtLongDate = (iso: string) =>
  tf(station.tz, { day: "numeric", month: "long", year: "numeric" }).format(calendarDate(iso));
export const year = (iso: string) => iso.slice(0, 4);
export const fmtDuration = (sec: number) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  const mm = String(m).padStart(h ? 2 : 1, "0"), ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};
