/**
 * Puts your own material into the shared dataset, and builds the sparse states. Your material
 * takes over matching placeholder slots, so all three concepts always show identical content.
 */
import { album, articles, issue, live, recordings, residents, setNow, upcoming, NOW, type Article, type Block } from "./fixtures";
import { stationLocalToIso } from "../../../shared/stationTime";

export type Scenario = "full" | "launch" | "quiet";

export interface MyContent {
  article?: { kind?: Article["kind"]; title?: string; deck?: string; author?: string; photographer?: string; date?: string };
  articleText?: string;
  mix?: { title?: string; presenter?: string; date?: string; genre?: string; note?: string; description?: string; durationMinutes?: number; tracklist?: string[] };
  resident?: { name?: string; role?: string; bio?: string };
  broadcast?: { programme?: string; presenter?: string; date?: string; start?: string; end?: string; note?: string };
  photoCaptions?: string[];
}

export const SLOTS = { article: "ines-calderon-in-conversation", mix: "006", resident: "marisol-vega" };

/** Plain text in, article blocks out. See my-content/README.md for the few markers. */
export function parseArticle(text: string): Block[] {
  return text.split(/\n\s*\n/).map(chunk => chunk.trim()).filter(Boolean).map((chunk): Block => {
    const photo = chunk.match(/^\[photo ([123])(?:\s*\|\s*(.*))?\]$/i);
    if (photo) return { type: "image", image: `h${photo[1]}`, caption: photo[2] ?? "", wide: true };
    const one = chunk.replace(/\s*\n\s*/g, " ");
    if (/^Q:\s*/i.test(one)) return { type: "qa-q", text: one.replace(/^Q:\s*/i, "") };
    if (/^A:\s*/i.test(one)) return { type: "qa-a", text: one.replace(/^A:\s*/i, "") };
    if (one.startsWith("## ")) return { type: "h", text: one.slice(3) };
    if (one.startsWith("> ")) return { type: "quote", text: one.slice(2) };
    return { type: "p", text: one };
  });
}

const seconds = (stamp: string) => stamp.split(":").reduce((total, part) => total * 60 + Number(part), 0);

/** "12:30 Artist - Title" */
export const parseTrack = (line: string) => {
  const [, stamp = "0:00", rest = line] = line.match(/^\s*([\d:]+)\s+(.*)$/) ?? [];
  const [artist, ...title] = rest.split(/\s+[-–—]\s+/);
  return { at: seconds(stamp), artist, title: title.join(" - ") };
};

/** Drops keys that are missing or blank so placeholders stay in place. */
const given = <T extends object>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "")) as Partial<T>;

export function applyContent(mine: MyContent, files: { artwork?: string; audio?: string } = {}, today = new Date()) {
  const { article, articleText, mix, resident, broadcast } = mine;

  const piece = articles.find(a => a.slug === SLOTS.article)!;
  // Once a slot is yours, placeholder prose you did not replace is removed rather than left beside it.
  if (article?.title || articleText) {
    Object.assign(piece, { deck: "", heroCaption: "", authors: [] });
    const body = articleText?.trim() ? parseArticle(articleText) : undefined;
    const words = body?.reduce((n, b) => n + (b.text?.split(/\s+/).length ?? 0), 0) ?? 0;
    const authors = [
      ...(article?.author ? [{ role: "Words", name: article.author }] : []),
      ...(article?.photographer ? [{ role: "Photography", name: article.photographer }] : []),
    ];
    Object.assign(piece, given({
      kind: article?.kind, title: article?.title, deck: article?.deck, date: article?.date, body,
      authors: authors.length ? authors : undefined,
      readingMinutes: words ? Math.max(1, Math.round(words / 230)) : undefined,
      heroCaption: mine.photoCaptions?.[0], source: "real" as const,
    }));
  }

  const recording = recordings.find(r => r.id === SLOTS.mix)!;
  if (mix?.title || files.audio) {
    Object.assign(recording, { note: "", description: "", tracklist: [] });
  }
  if (mix) {
    Object.assign(recording, given({
      title: mix.title, presenter: mix.presenter, date: mix.date, genre: mix.genre, note: mix.note, description: mix.description,
      durationSec: mix.durationMinutes ? Math.round(mix.durationMinutes * 60) : undefined,
      tracklist: mix.tracklist?.length ? mix.tracklist.map(parseTrack) : undefined, source: "real" as const,
    }));
  }
  if (files.artwork) recording.artwork = files.artwork;
  if (files.audio) recording.audioUrl = files.audio;

  if (resident?.name) {
    const person = residents.find(r => r.id === SLOTS.resident)!;
    const placeholder = person.name;
    Object.assign(person, given({ name: resident.name, role: resident.role, bio: resident.bio, source: "real" as const }));
    for (const item of [live, ...upcoming, ...recordings]) if (item.presenter === placeholder) item.presenter = resident.name;
  }

  if (broadcast?.programme && broadcast.date && broadcast.start) {
    const at = (time: string) => stationLocalToIso(`${broadcast.date}T${time}`);
    // The placeholder broadcasts are dated around a fixed day, so show yours alone, dated from today.
    upcoming.splice(0, upcoming.length, {
      id: "mine", programme: broadcast.programme, presenter: broadcast.presenter || resident?.name || "Enamorado Radio",
      start: at(broadcast.start), end: at(broadcast.end || broadcast.start), note: broadcast.note,
    });
    setNow(today.toISOString());
  }
}

const keep = <T,>(list: T[], wanted: (item: T) => boolean) => list.splice(0, list.length, ...list.filter(wanted));

export function applyScenario(scenario: Scenario) {
  if (scenario === "launch") {
    // What a first week plausibly holds: one feature, two recordings, one broadcast.
    keep(articles, a => a.slug === SLOTS.article);
    keep(recordings, r => r.id === SLOTS.mix || r.id === "001");
    keep(residents, r => r.id === "jarrad" || r.id === SLOTS.resident);
    upcoming.splice(1);
  }
  if (scenario === "quiet") {
    const newest = [...articles.map(a => a.date), ...recordings.map(r => r.date)].sort().at(-1)!;
    const later = new Date(`${newest}T12:00:00Z`);
    later.setUTCDate(later.getUTCDate() + 21);
    if (later.toISOString() > new Date(NOW).toISOString()) setNow(later.toISOString());
    upcoming.splice(0);
    Object.assign(live, {
      programme: "From the archive", presenter: "Enamorado Radio", start: NOW, end: NOW,
      nowPlaying: { artist: "Enamorado Radio", title: recordings.find(r => r.id === "001")?.title ?? "Archive" },
    });
  }

  // Drop links to anything the scenario removed.
  const exists = (id: string) => recordings.some(r => r.id === id) || articles.some(a => a.slug === id);
  for (const a of articles) {
    a.related = a.related.filter(exists);
    if (a.companion && !exists(a.companion)) a.companion = undefined;
  }
  for (const r of recordings) if (r.relatedArticle && !exists(r.relatedArticle)) r.relatedArticle = undefined;
  keep(issue.contents, c => exists(c.slug));
  if (!recordings.length) album.note = "";
}
