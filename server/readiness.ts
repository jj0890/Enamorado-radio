/**
 * Whether this instance can do its job, for the hosting platform and for monitoring.
 * /health only says the process is up. This also checks the database, its structure, the
 * upload folder and the article scheduler. The station is deliberately left out: the site
 * stays useful while it is down. The answer names what failed and nothing more.
 */
import type { Query } from "./schemaUpgrade";
import { verifySchema } from "./schemaVerify";
import { storageProblem } from "./filePaths";

const CHECKS = ["database", "schema", "storage", "scheduler"] as const;
type Check = (typeof CHECKS)[number];

export interface Readiness {
  ok: boolean;
  checks: Record<Check, "ok" | "failed">;
}

export interface Probes {
  query: Query;
  /** When the scheduler last did its work, or started if it has not run yet. */
  schedulerAlive: () => number | null;
  storage?: () => string | null;
  now?: () => number;
  log?: (message: string) => void;
}

const DATABASE_WAIT = 3000;
const SCHEDULER_SILENCE = 3 * 60_000; // it runs every minute

export function createReadiness({ query, schedulerAlive, storage = storageProblem, now = Date.now, log = console.error }: Probes) {
  let schemaVerified = false;
  let last: { at: number; result: Readiness } | undefined;
  let pending: Promise<Readiness> | undefined;

  const withinLimit = <T>(work: Promise<T>) => new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("no answer in time")), DATABASE_WAIT);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });

  async function check(): Promise<Readiness> {
    const problems: Partial<Record<Check, string>> = {};

    try {
      await withinLimit(query("select 1"));
    } catch (error) {
      problems.database = (error as Error).message;
    }

    // The structure only changes with a deployment, so one pass is enough
    if (problems.database) {
      if (!schemaVerified) problems.schema = "not checked: no database";
    } else if (!schemaVerified) {
      try {
        const critical = (await withinLimit(verifySchema(query))).filter(f => f.severity === "critical");
        if (critical.length) problems.schema = critical.map(f => `${f.table}: ${f.problem}`).join("; ");
        else schemaVerified = true;
      } catch (error) {
        problems.schema = (error as Error).message;
      }
    }

    const unsafe = storage();
    if (unsafe) problems.storage = unsafe;

    const alive = schedulerAlive();
    if (alive === null || now() - alive > SCHEDULER_SILENCE) problems.scheduler = "the publishing job is not running";

    for (const [name, problem] of Object.entries(problems)) log(`[ready] ${name}: ${problem}`);
    const checks = Object.fromEntries(CHECKS.map(c => [c, problems[c] ? "failed" : "ok"])) as Readiness["checks"];
    return { ok: Object.keys(problems).length === 0, checks };
  }

  /** Repeated calls within a few seconds share one answer, so this can't be used to load the database. */
  return async function readiness(): Promise<Readiness> {
    if (last && now() - last.at < 5000) return last.result;
    pending ??= check().then(result => {
      last = { at: now(), result };
      return result;
    }).finally(() => { pending = undefined; });
    return pending;
  };
}
