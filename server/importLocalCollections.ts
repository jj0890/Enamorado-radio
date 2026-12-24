/**
 * One-time copy of the episode submission and album data that used to live in ./data/*.json
 * into Postgres. It only adds rows and never touches accounts.
 *
 *   npm run db:import-local -- --dry-run   # report what would happen, change nothing
 *   npm run db:import-local
 *
 * All or nothing: if the database already holds a different record under an id (or month or
 * slug) that the files use, nothing is written. Safe to run again after a successful import.
 */
import { readFile } from "fs/promises";
import path from "path";
import { pathToFileURL } from "url";
import { eq, sql, getTableColumns } from "drizzle-orm";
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

export interface ImportResult { collection: string; found: number; imported: number[]; alreadyThere: number; orphaned: number[] }

export class ImportConflictError extends Error {
  constructor(public conflicts: string[]) {
    super(`Nothing was imported. The database already holds different records:\n  ${conflicts.join("\n  ")}`);
    this.name = "ImportConflictError";
  }
}

class DryRun extends Error {}

/** Is this database row the one in the file? Creation times never change, so prefer them. */
function sameRecord(existing: any, row: any, columns: Record<string, { dataType: string }>) {
  for (const stamp of ["createdAt", "submittedAt"]) {
    if (row[stamp] && columns[stamp]) return existing[stamp]?.getTime() === new Date(row[stamp]).getTime();
  }
  return Object.keys(columns).every(key => columns[key].dataType === "date" || row[key] == null || JSON.stringify(existing[key]) === JSON.stringify(row[key]));
}

async function readRows(dir: string, file: string): Promise<any[]> {
  try {
    const parsed = JSON.parse(await readFile(path.join(dir, `${file}.json`), "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error: any) {
    if (error.code === "ENOENT") return [];
    throw new Error(`Could not read ${file}.json: ${error.message}`);
  }
}

export async function importLocalCollections(
  dir = path.join(process.cwd(), "data"),
  { dryRun = false }: { dryRun?: boolean } = {},
): Promise<ImportResult[]> {
  // Read every file first, so a damaged one stops the run before the database is touched.
  const files = await Promise.all(COLLECTIONS.map(async spec => ({ spec, rows: await readRows(dir, spec.file) })));
  const results: ImportResult[] = [];
  const conflicts: string[] = [];

  try {
    await db.transaction(async tx => {
      for (const { spec, rows } of files) {
        const table = spec.table as any;
        const columns = getTableColumns(table) as Record<string, { dataType: string }>;
        const parents: Record<string, Set<number>> = {};
        for (const [key, source] of Object.entries(("parents" in spec ? spec.parents : {}) as Record<string, string>)) {
          const parent: any = source === "residents" ? residents : COLLECTIONS.find(c => c.file === source)!.table;
          parents[key] = new Set((await tx.select({ id: parent.id }).from(parent)).map((r: any) => r.id));
        }

        const result: ImportResult = { collection: spec.file, found: rows.length, imported: [], alreadyThere: 0, orphaned: [] };
        results.push(result);
        for (const row of rows) {
          if (Object.entries(parents).some(([key, known]) => !known.has(row[key]))) { result.orphaned.push(row.id); continue; }
          const [existing] = await tx.select().from(table).where(eq(table.id, row.id));
          if (existing) {
            if (sameRecord(existing, row, columns)) result.alreadyThere++;
            else conflicts.push(`${spec.file} id ${row.id}`);
            continue;
          }
          const values: Record<string, any> = {};
          for (const [key, column] of Object.entries(columns)) {
            const value = row[key];
            if (value === undefined || value === null) continue;
            values[key] = column.dataType === "date" ? new Date(value) : value;
          }
          const added = (await tx.insert(table).values(values).onConflictDoNothing().returning()) as unknown[];
          if (added.length) result.imported.push(row.id);
          else conflicts.push(`${spec.file} id ${row.id} (its month or slug is already used)`);
        }
      }
      if (conflicts.length) throw new ImportConflictError(conflicts);
      if (dryRun) throw new DryRun();
    });
  } catch (error) {
    if (!(error instanceof DryRun)) throw error;
    return results;
  }

  // Keep new rows from colliding with imported ids.
  for (const { spec } of files) {
    await db.execute(sql.raw(
      `SELECT setval(pg_get_serial_sequence('${spec.name}', 'id'), (SELECT COALESCE(MAX(id), 0) + 1 FROM ${spec.name}), false)`,
    ));
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dryRun = process.argv.includes("--dry-run");
  importLocalCollections(undefined, { dryRun })
    .then(results => {
      if (dryRun) console.log("Dry run: nothing was changed.");
      for (const r of results) {
        console.log(`${r.collection}: ${r.found} in file, ${r.imported.length} ${dryRun ? "to import" : "imported"}${r.imported.length ? ` (ids ${r.imported.join(", ")})` : ""}, ${r.alreadyThere} already there${r.orphaned.length ? `, skipped ids ${r.orphaned.join(", ")} (missing a parent record)` : ""}`);
      }
      process.exit(0);
    })
    .catch(error => { console.error(error.message); process.exit(1); });
}
