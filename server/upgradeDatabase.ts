/**
 *   npm run db:upgrade -- --dry-run   # show what would change, change nothing
 *   npm run db:upgrade
 *
 * All or nothing, and safe to run again. A new, empty database can use it or db:push.
 */
import { pool } from "./db";
import { planUpgrade } from "./schemaUpgrade";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const client = await pool.connect();
  try {
    const statements = await planUpgrade(sql => client.query(sql));
    if (!statements.length) return console.log("The database is up to date. Nothing to do.");
    console.log(statements.join("\n"));
    if (dryRun) return console.log(`\nDry run: ${statements.length} change(s) listed above, nothing written.`);
    await client.query("BEGIN");
    try {
      for (const statement of statements) await client.query(statement);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
    console.log(`\nApplied ${statements.length} change(s).`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(error => {
  console.error("Upgrade failed, nothing was changed:", error.message);
  process.exit(1);
});
