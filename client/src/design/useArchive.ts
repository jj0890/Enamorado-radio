import { useMemo, useState } from "react";
import { recordings, type Recording } from "./fixtures";

export type ArchiveFilter = "all" | "resident" | "guest" | "community";
export const FILTERS: { id: ArchiveFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "resident", label: "Residents" },
  { id: "guest", label: "Guests" },
  { id: "community", label: "Community" },
];

/** Search + filter + sort for the archive. Pure and independent of any visual concept. */
export function useArchive() {
  const [filter, setFilter] = useState<ArchiveFilter>("all");
  const [query, setQuery] = useState("");
  const [newestFirst, setNewestFirst] = useState(true);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recordings
      .filter(r => filter === "all" || r.kind === filter)
      .filter(r => !q || [r.title, r.presenter, r.genre, r.note, ...r.tracklist.map(t => `${t.artist} ${t.title}`)].join(" ").toLowerCase().includes(q))
      .sort((a, b) => (newestFirst ? b.number - a.number : a.number - b.number));
  }, [filter, query, newestFirst]);

  return { items, filter, setFilter, query, setQuery, newestFirst, setNewestFirst, total: recordings.length };
}

export const kindLabel = (r: Recording) => (r.kind === "resident" ? "Resident" : r.kind === "guest" ? "Guest" : "Community");
export const pad = (n: number) => String(n).padStart(3, "0");
