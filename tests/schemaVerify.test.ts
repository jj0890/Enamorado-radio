import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { createRequire } from "module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../shared/schema";
import { planUpgrade } from "../server/schemaUpgrade";
import { verifySchema, normaliseType } from "../server/schemaVerify";

const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");
const pg = new PGlite();
const query = (sql: string) => pg.query(sql) as Promise<{ rows: any[] }>;

/** Damage the database, check, and put it back. */
async function after(damage: string) {
  await pg.exec("begin");
  await pg.exec(damage);
  return verifySchema(query);
}
const critical = async (damage: string) =>
  (await after(damage)).filter(f => f.severity === "critical").map(f => `${f.table}: ${f.problem}`);
const constraint = async (table: string, kind: string, column: string) => (await query(`
  select con.conname from pg_constraint con join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any(con.conkey)
  where con.conrelid = '${table}'::regclass and con.contype = '${kind}' and a.attname = '${column}'`)).rows[0].conname as string;

beforeAll(async () => {
  await (await pushSchema(schema, drizzle(pg, { schema }))).apply();
}, 60_000);
afterEach(async () => { await pg.exec("rollback"); });

describe("verifying a database against the code", () => {
  it("finds nothing to report in a freshly built one", async () => {
    await pg.exec("begin");
    expect(await verifySchema(query)).toEqual([]);
  });

  it("reports the missing username rule that the upgrade planner does not see", async () => {
    const name = await constraint("admins", "u", "username");
    expect(await critical(`alter table admins drop constraint "${name}"`))
      .toEqual(["admins: unique rule on (username) is missing, so duplicates are accepted"]);
    // The gap this check exists for
    expect(await planUpgrade(query)).toEqual([]);
  });

  it("accepts the same rule under another name or as a unique index", async () => {
    const name = await constraint("admins", "u", "username");
    expect(await after(`alter table admins drop constraint "${name}"; create unique index by_hand on admins (username)`)).toEqual([]);
  });

  it("does not count a partial index as the rule", async () => {
    const name = await constraint("admins", "u", "username");
    expect(await critical(`alter table admins drop constraint "${name}"; create unique index by_hand on admins (username) where active`))
      .toContain("admins: unique rule on (username) is missing, so duplicates are accepted");
  });

  it("reports missing and weakened links between tables", async () => {
    const name = await constraint("staff_tokens", "f", "admin_id");
    expect(await critical(`alter table staff_tokens drop constraint "${name}"`))
      .toEqual(["staff_tokens: link (admin_id) → admins(id) is not enforced"]);
    await pg.exec("rollback");
    expect(await critical(`alter table staff_tokens drop constraint "${name}";
      alter table staff_tokens add foreign key (admin_id) references admins(id) on delete cascade`))
      .toEqual(['staff_tokens: link (admin_id) → admins(id) does "cascade" on delete, the code expects "no action"']);
  });

  it("reports incompatible existing columns", async () => {
    expect(await critical("alter table admins alter column session_version type text")).toEqual(
      ["admins: column session_version is text, the code expects integer"]);
    await pg.exec("rollback");
    expect(await critical("alter table admins alter column password drop not null")).toEqual(
      ["admins: column password should be required but accepts empty values"]);
    await pg.exec("rollback");
    expect(await critical("alter table admins alter column email set not null")).toEqual(
      ["admins: column email is required in the database but the code may leave it empty"]);
    await pg.exec("rollback");
    expect(await critical("alter table admins alter column role drop default")).toEqual(
      ["admins: column role has no default, so new rows are rejected"]);
    await pg.exec("rollback");
    expect(await critical("alter table admins add column legacy text not null")).toEqual(
      ["admins: column legacy is not used by the code but is required, so new rows are rejected"]);
  });

  it("reports missing tables, columns and primary keys", async () => {
    expect(await critical("drop table staff_tokens")).toEqual(["staff_tokens: table is missing"]);
    await pg.exec("rollback");
    expect(await critical("alter table admins drop column bio")).toEqual(["admins: column bio is missing"]);
    await pg.exec("rollback");
    const pkey = await constraint("staff_tokens", "p", "id");
    expect(await critical(`alter table staff_tokens drop constraint "${pkey}"`))
      .toEqual(["staff_tokens: primary key on (id) is missing"]);
  });

  it("warns, without failing, about differences the app can live with", async () => {
    const found = await after(`alter table admins alter column role set default 'viewer';
      create unique index one_name on admins (display_name);
      alter table admins add column note text`);
    expect(found.map(f => f.severity)).toEqual(["warning", "warning"]);
  });

  it("only reads", async () => {
    await pg.exec("begin read only");
    await expect(verifySchema(query)).resolves.toEqual([]);
  });

  it("spells types the way the database does", () => {
    expect(["serial", "varchar(20)", "timestamp", "text[]", "decimal(10, 2)", "timestamp (3) with time zone"].map(normaliseType))
      .toEqual(["integer", "character varying(20)", "timestamp without time zone", "text[]", "numeric(10,2)", "timestamp(3) with time zone"]);
  });
});

describe("upgrading a database left behind by an older version", () => {
  const older = async (rowsInUsers = false) => {
    const db = new PGlite();
    const run = (sql: string) => db.query(sql) as Promise<{ rows: any[] }>;
    await (await pushSchema(schema, drizzle(db, { schema }))).apply();
    await db.exec(`
      drop table open_calls cascade;
      alter table users drop column email, drop column handle;
      alter table users add column username text not null unique, add column password text not null;
    `);
    if (rowsInUsers) await db.exec("insert into users (username, password, password_hash, display_name) values ('a', 'b', 'c', 'd')");
    return { db, run };
  };

  it("leaves nothing critical: old required columns are eased and links to new tables added", async () => {
    const { db, run } = await older();
    for (const statement of await planUpgrade(run)) await db.query(statement);
    expect((await verifySchema(run)).filter(f => f.severity === "critical")).toEqual([]);
    expect(await planUpgrade(run)).toEqual([]);
  }, 60_000);

  it("stops with the reason, having written nothing, when existing rows make a change impossible", async () => {
    const { run } = await older(true);
    await expect(planUpgrade(run)).rejects.toThrow("users has rows, and the new required column email has no value to give them");
  }, 60_000);
});
