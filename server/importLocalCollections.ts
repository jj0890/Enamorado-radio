/**
 * One-time copy of the episode submission and album data that used to live in ./data/*.json
 * into Postgres. Safe to re-run: rows whose id already exists are left alone. It only adds
 * rows and never touches accounts.
 *
 *   npm run db:import-local
 */
import { readFile } from "fs/promises";
import path from "path";
import { pathToFileURL } from "url";
import { sql, getTableColumns } from "drizzle-orm";
import { db } from "./db";
import {
  albumSuggestions, albumVotes, albumPicks, albumPickItems, albumSuggestionNotes,
  episodeSubmissions, residents,
} from "../shared/schema";

// Order matters: parents before the rows that reference them.
const COLLECTIONS = [
  { file: "albumSuggestions", table: albumSuggestions, name: "album_suggestions" },
  { file: "albumVotes", table: albumVotes, name: "album_votes", parents: { suggestionId: "albumSuggestions" } },
  { file: "albumSuggestionNotes", table: albumSuggestionNotes, name: "album_suggestion_notes", parents: { suggestionId: "albumSuggestions" } },
  { file: "albumPicks", table: albumPicks, name: "album_picks" },
  { file: "albumPickItems", table: albumPickItems, name: "album_pick_items", parents: { pickId: "albumPicks", suggestionId: "albumSuggestions" } },
  { file: "episodeSubmissions", table: episodeSubmissions, name: "episode_submissions", parents: { residentId: "residents" } },
] as const;

export interface ImportResult { collection: string; found: number; imported: number; skipped: number[] }

async function readRows(dir: string, file: string): Promise<any[]> {
  try {
    const parsed = JSON.parse(await readFile(path.join(dir, `${file}.json`), "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error: any) {
    if (error.code === "ENOENT") return [];
    throw new Error(`Could not read ${file}.json: ${error.message}`);
  }
}

export async function importLocalCollections(dir = path.join(process.cwd(), "data")): Promise<ImportResult[]> {
  const ids = async (table: any) => new Set((await db.select({ id: table.id }).from(table)).map((r: any) => r.id));
  const results: ImportResult[] = [];

  for (const spec of COLLECTIONS) {
    const rows = await readRows(dir, spec.file);
    const columns = getTableColumns(spec.table) as Record<string, { dataType: string }>;
    const parents: Record<string, Set<number>> = {};
    for (const [key, source] of Object.entries(("parents" in spec ? spec.parents : {}) as Record<string, string>)) {
      parents[key] = await ids(source === "residents" ? residents : COLLECTIONS.find(c => c.file === source)!.table);
    }

    let imported = 0;
    const skipped: number[] = [];
    for (const row of rows) {
      if (Object.entries(parents).some(([key, known]) => !known.has(row[key]))) { skipped.push(row.id); continue; }
      const values: Record<string, any> = {};
      for (const [key, column] of Object.entries(columns)) {
        const value = row[key];
        if (value === undefined || value === null) continue;
        values[key] = column.dataType === "date" ? new Date(value) : value;
      }
      const added = await db.insert(spec.table).values(values as any).onConflictDoNothing().returning();
      if (added.length) imported++; else skipped.push(row.id);
    }

    // Keep new rows from colliding with imported ids.
    await db.execute(sql.raw(
      `SELECT setval(pg_get_serial_sequence('${spec.name}', 'id'), (SELECT COALESCE(MAX(id), 0) + 1 FROM ${spec.name}), false)`,
    ));
    results.push({ collection: spec.file, found: rows.length, imported, skipped });
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  importLocalCollections()
    .then(results => {
      for (const r of results) {
        console.log(`${r.collection}: ${r.imported}/${r.found} imported${r.skipped.length ? `, skipped ids ${r.skipped.join(", ")} (already present or missing a parent record)` : ""}`);
      }
      process.exit(0);
    })
    .catch(error => { console.error("Import failed:", error.message); process.exit(1); });
}
