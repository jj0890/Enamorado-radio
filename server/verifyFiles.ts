/**
 *   npm run files:verify      (with the same DATABASE_URL and FILES_DIR as the app)
 *
 * Read-only. Exit 0: every referenced file is there. Exit 1: some are missing.
 * Exit 2: the check could not run.
 */
import { pool } from "./db";
import { checkFiles } from "./fileCheck";

async function main() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const { checked, missing } = await checkFiles(sql => client.query(sql));
    await client.query("ROLLBACK");
    for (const m of missing) console.log(`MISSING  ${m.table} #${m.id}: ${m.file}`);
    console.log(`${missing.length ? "\n" : ""}${checked} file reference(s) checked, ${missing.length} missing.`
      + ` Looked in ${process.env.FILES_DIR || "the app folder (FILES_DIR is not set)"}.`);
    process.exitCode = missing.length ? 1 : 0;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(error => {
  console.error("Could not check files:", error.message);
  process.exit(2);
});
