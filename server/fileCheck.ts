/**
 * Finds files the database refers to that are not on disk, for checking a new volume or a
 * restored backup. It only reads. Covers paths saved by uploads and /uploads, /artwork and
 * /avatars addresses anywhere in a row, including inside article bodies. Files kept in cloud
 * storage or on the station are addressed by full URL or station path and are not checked.
 */
import fs from "fs";
import path from "path";
import { publicFilesDir, resolveStoredFile, uploadsDir } from "./filePaths";
import type { Query } from "./schemaUpgrade";

export interface FileReport {
  checked: number;
  missing: { table: string; id: unknown; file: string }[];
}

/** Columns that hold a path on the server's own disk. */
const PATH_COLUMNS = new Set(["audio_file_path", "file_path"]);
/** A site address for a stored file. A domain before it means it lives somewhere else. */
const ADDRESS = /(?<![\w.\-:\/])\/(uploads|artwork|avatars)\/[^\s"'<>()?#\\]+/g;

function onDisk(address: string): boolean {
  let name = address;
  try { name = decodeURIComponent(address); } catch { /* keep it as written */ }
  const [, folder, ...rest] = name.split("/");
  const places = folder === "uploads"
    ? [path.join(uploadsDir, ...rest)]
    // Artwork and avatars may also be ones that ship with the app
    : [path.join(publicFilesDir, folder, ...rest), path.join("public", folder, ...rest)];
  return places.some(p => fs.existsSync(p));
}

/** Every piece of text in a row's value, however deeply it is nested. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
}

export async function checkFiles(query: Query): Promise<FileReport> {
  const report: FileReport = { checked: 0, missing: [] };
  const tables = await query(
    "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name");
  for (const { table_name: table } of tables.rows) {
    const { rows } = await query(`select to_jsonb(t) as row from "${String(table).replace(/"/g, '""')}" t`);
    for (const { row } of rows) {
      const seen = new Set<string>();
      const look = (file: string, found: () => boolean) => {
        if (seen.has(file)) return;
        seen.add(file);
        report.checked++;
        if (!found()) report.missing.push({ table, id: row.id, file });
      };
      for (const [column, value] of Object.entries(row)) {
        // An episode held back from the station keeps its recording's path as its audio address
        const held = column === "audio_url" && typeof value === "string" && /\/submissions\/[^/]+$/.test(value);
        if (PATH_COLUMNS.has(column) || held) {
          if (typeof value === "string" && value) look(value, () => fs.existsSync(resolveStoredFile(value)));
          continue;
        }
        for (const text of strings(value)) {
          for (const [address] of Array.from(text.matchAll(ADDRESS))) look(address, () => onDisk(address));
        }
      }
    }
  }
  return report;
}
