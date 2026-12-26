/**
 * Finds files the database refers to that are not on disk, for checking a new volume or a
 * restored backup. It only reads. Covers paths saved by uploads and /uploads, /artwork,
 * /avatars, /episodes and /attached_assets addresses anywhere in a row, including inside article bodies. Files kept in cloud
 * storage or on the station are addressed by full URL or station path and are not checked.
 */
import fs from "fs";
import path from "path";
import { publicFilesDir, resolveStoredFile, uploadsDir } from "./filePaths";
import type { Query } from "./schemaUpgrade";

export interface FileReport {
  checked: number;
  missing: Reference[];
  /** References that are there, with where each file is on disk. */
  found: (Reference & { path: string })[];
}
export interface Reference { table: string; id: unknown; file: string }

/** Columns that hold a path on the server's own disk. */
const PATH_COLUMNS = new Set(["audio_file_path", "file_path"]);
/** A site address for a stored file. A domain before it means it lives somewhere else. */
const ADDRESS = /(?<![\w.\-:\/])(?:\/(?:uploads|artwork|avatars|attached_assets)\/[^\s"'<>()?#\\]+|\/episodes\/[^\s"'<>()?#\\\/]+\.(?:mp3|m4a|wav|flac|ogg|jpe?g|png|webp))/g;
/** A field that is only an address may have spaces or brackets in the file name. */
const WHOLE = /^\/(uploads|artwork|avatars|attached_assets|episodes)\/[^"'<>?#\n]+\.\w{2,5}$/;
const addresses = (text: string) => WHOLE.test(text) ? [text] : Array.from(text.matchAll(ADDRESS), m => m[0]);

function onDisk(address: string): string | undefined {
  let name = address.trim();
  try { name = decodeURIComponent(name); } catch { /* keep it as written */ }
  const [, folder, ...rest] = name.split("/");
  const places = folder === "uploads"
    ? [path.join(uploadsDir, ...rest)]
    : folder === "attached_assets"
      ? [path.join(folder, ...rest)]
      // Artwork, avatars and episodes may also be ones that ship with the app
      : [path.join(publicFilesDir, folder, ...rest), path.join("public", folder, ...rest)];
  return places.find(p => fs.existsSync(p));
}

/** Every piece of text in a row's value, however deeply it is nested. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
}

export async function checkFiles(query: Query): Promise<FileReport> {
  const report: FileReport = { checked: 0, missing: [], found: [] };
  const tables = await query(
    "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name");
  for (const { table_name: table } of tables.rows) {
    const { rows } = await query(`select to_jsonb(t) as row from "${String(table).replace(/"/g, '""')}" t`);
    for (const { row } of rows) {
      const seen = new Set<string>();
      const look = (file: string, find: () => string | undefined) => {
        if (seen.has(file)) return;
        seen.add(file);
        report.checked++;
        const at = find();
        if (at) report.found.push({ table, id: row.id, file, path: at });
        else report.missing.push({ table, id: row.id, file });
      };
      for (const [column, value] of Object.entries(row)) {
        // An episode held back from the station keeps its recording's path as its audio address
        const held = column === "audio_url" && typeof value === "string" && /\/submissions\/[^/]+$/.test(value);
        if (PATH_COLUMNS.has(column) || held) {
          if (typeof value === "string" && value) look(value, () => { const at = resolveStoredFile(value); return fs.existsSync(at) ? at : undefined; });
          continue;
        }
        for (const text of strings(value)) {
          for (const address of addresses(text)) look(address, () => onDisk(address));
        }
      }
    }
  }
  return report;
}
