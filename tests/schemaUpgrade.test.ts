import { describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { planUpgrade } from "../server/schemaUpgrade";

describe("upgrading an existing database", () => {
  it("adds missing tables and columns, keeps the rows, and then has nothing left to do", async () => {
    const pg = new PGlite();
    const query = (sql: string) => pg.query(sql) as Promise<{ rows: any[] }>;
    // Older, smaller versions of two tables, with data in them
    await pg.exec(`
      create table admins (id serial primary key, username text not null unique, password text not null, role text not null default 'admin', created_at timestamp default now());
      create table editorial_projects (id serial primary key, title text not null, type text not null, status text not null default 'planning', assigned_to text, editorial_notes text, created_at timestamp default now(), updated_at timestamp default now());
      insert into admins (username, password) values ('old', 'x');
      insert into editorial_projects (title, type, status, assigned_to, editorial_notes) values ('Old draft', 'essay', 'copy-edit', 'Jamie', 'keep me');
    `);

    const statements = await planUpgrade(query);
    // Only creating and adding
    for (const statement of statements) expect(statement).toMatch(/^(CREATE (TABLE|INDEX|UNIQUE INDEX) |ALTER TABLE "\w+" ADD )/);
    for (const statement of statements) await pg.query(statement);

    // A new column arrives with its rules: the account-to-resident link stays one-to-one
    const rules = statements.filter(x => x.includes('("resident_id")') && x.startsWith('ALTER TABLE "admins" ADD CONSTRAINT'));
    expect(rules.some(x => x.includes("UNIQUE"))).toBe(true);
    expect(rules.some(x => x.includes("FOREIGN KEY") && x.includes("ON DELETE set null"))).toBe(true);

    expect((await query("select active, session_version from admins")).rows).toEqual([{ active: true, session_version: 0 }]);
    expect((await query("select status, assigned_to, editorial_notes, version, assignee_id from editorial_projects")).rows)
      .toEqual([{ status: "copy-edit", assigned_to: "Jamie", editorial_notes: "keep me", version: 1, assignee_id: null }]);
    await pg.query("insert into staff_tokens (admin_id, token_hash, purpose, expires_at) values (1, 'h', 'invite', now())");
    expect(await planUpgrade(query)).toEqual([]);
  }, 30_000);
});
