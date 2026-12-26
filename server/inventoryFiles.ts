/**
 *   npm run files:inventory -- [app folder]
 *
 * What media is in a copy of the app, what the database refers to, and what would have to be
 * moved to a server. Reads only: nothing is uploaded, downloaded or changed. Without
 * DATABASE_URL it reports the folders alone.
 */
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";

const FOLDERS = ["uploads", "public", "attached_assets", "submissions", "temp_audio"];
const size = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
const total = (files: string[]) => size(files.reduce((sum, file) => sum + fs.statSync(file).size, 0));
/** A file kept in iCloud or similar: it has a size but takes no space here. */
const notDownloaded = (file: string) => { const s = fs.statSync(file); return s.size > 0 && s.blocks === 0; };

function list(folder: string): string[] {
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const at = path.join(folder, entry.name);
    return entry.isDirectory() ? list(at) : entry.name === ".DS_Store" ? [] : [at];
  });
}

function inGit(): Set<string> {
  try {
    return new Set(execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\0").map(f => path.normalize(f)));
  } catch { return new Set(); }
}

async function main() {
  process.chdir(process.argv[2] ?? ".");
  const tracked = inGit();
  console.log(`Folder: ${process.cwd()}\n\nON THIS COMPUTER`);
  const all: string[] = [];
  for (const folder of FOLDERS) {
    const files = list(folder);
    if (!files.length) continue;
    all.push(...files);
    const away = files.filter(notDownloaded).length;
    console.log(`  ${folder.padEnd(16)} ${String(files.length).padStart(4)} files  ${total(files).padStart(10)}`
      + `  ${files.filter(f => tracked.has(f)).length} in Git${away ? `, ${away} NOT DOWNLOADED (cloud only)` : ""}`);
  }

  if (!process.env.DATABASE_URL) return console.log("\nDATABASE_URL is not set, so database references were not checked.");
  const { pool } = await import("./db");
  const { checkFiles } = await import("./fileCheck");
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const { found, missing } = await checkFiles(sql => client.query(sql));
    await client.query("ROLLBACK");

    const used = new Set(found.map(f => path.normalize(path.relative(process.cwd(), path.resolve(f.path)))));
    const need = Array.from(used).filter(f => !tracked.has(f));
    console.log(`\nREFERRED TO BY THE DATABASE\n  ${used.size} file(s) here, ${missing.length} reference(s) to files that are not.`);
    for (const m of missing) console.log(`  MISSING  ${m.table} #${m.id}: ${m.file}`);

    console.log(`\nTO MOVE TO A SERVER (referred to, and not in Git): ${need.length} file(s), ${total(need)}`);
    for (const file of need) {
      const notes = [notDownloaded(file) && "download it first", file.startsWith("attached_assets") && "move out of attached_assets: a server does not get that folder"];
      console.log(`  ${file}${notes.filter(Boolean).map(n => `  (${n})`).join("")}`);
    }
    const unused = all.filter(f => !used.has(f) && !tracked.has(f));
    console.log(`\nNothing refers to ${unused.length} other file(s), ${total(unused)}. They were left alone.`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(error => {
  console.error("Could not make the inventory:", error.message);
  process.exit(2);
});
