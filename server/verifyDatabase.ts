/**
 *   npm run db:verify
 *
 * Read-only. Exit 0: nothing critical. Exit 1: critical differences, so stop the deployment.
 * Exit 2: the check could not run.
 */
import { pool } from "./db";
import { verifySchema } from "./schemaVerify";

async function main() {
  const client = await pool.connect();
  try {
    // The database itself refuses writes for as long as the check runs
    await client.query("BEGIN READ ONLY");
    const findings = await verifySchema(sql => client.query(sql));
    await client.query("ROLLBACK");

    const critical = findings.filter(f => f.severity === "critical");
    for (const severity of ["critical", "warning"] as const) {
      for (const f of findings.filter(x => x.severity === severity)) {
        console.log(`${severity.toUpperCase().padEnd(9)}${f.table}: ${f.problem}`);
      }
    }
    console.log(findings.length
      ? `\n${critical.length} critical, ${findings.length - critical.length} warning(s). Nothing was changed.`
      : "The database matches what the code expects.");
    process.exitCode = critical.length ? 1 : 0;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(error => {
  console.error("Could not verify the database:", error.message);
  process.exit(2);
});
