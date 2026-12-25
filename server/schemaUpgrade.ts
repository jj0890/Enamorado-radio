/**
 * Adds what the code expects and an existing database lacks: missing tables and missing columns.
 * The one change it makes to an existing column is lifting "required" where the code now allows
 * it to be empty. It never renames, retypes or drops anything, and no stored value changes.
 */
import { createRequire } from "module";
import { is } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import * as schema from "../shared/schema";

export type Query = (sql: string) => Promise<{ rows: any[] }>;

/** The SQL needed to bring the connected database up to date, in order. */
export async function planUpgrade(query: Query): Promise<string[]> {
  const { generateDrizzleJson, generateMigration } = createRequire(import.meta.url)("drizzle-kit/api");
  const all: string[] = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));

  const have = new Map<string, Set<string>>();
  const required = new Set<string>();
  const found = await query("select table_name, column_name, is_nullable from information_schema.columns where table_schema = 'public'");
  for (const r of found.rows) {
    if (r.is_nullable === "NO") required.add(`${r.table_name}.${r.column_name}`);
    if (!have.has(r.table_name)) have.set(r.table_name, new Set());
    have.get(r.table_name)!.add(r.column_name);
  }

  const creates: string[] = [];
  const columns: string[] = [];
  const constraints: string[] = [];

  for (const value of Object.values(schema)) {
    if (!is(value, PgTable)) continue;
    const { name, columns: wanted } = getTableConfig(value);
    const create = all.find(s => s.startsWith(`CREATE TABLE "${name}" (`));
    if (!create) throw new Error(`No definition generated for table ${name}`);
    const about = (s: string) => s.startsWith(`ALTER TABLE "${name}" ADD CONSTRAINT`) || new RegExp(`INDEX .* ON "${name}" `).test(s);

    const existing = have.get(name);
    if (!existing) {
      creates.push(create);
      constraints.push(...all.filter(about));
      continue;
    }

    for (const column of wanted) {
      if (!column.notNull && !column.primary && required.has(`${name}.${column.name}`)) {
        columns.push(`ALTER TABLE "${name}" ALTER COLUMN "${column.name}" DROP NOT NULL;`);
      }
    }

    const lines = create.split("\n").map(l => l.trim().replace(/,$/, ""));
    for (const column of wanted.map(c => c.name).filter(c => !existing.has(c))) {
      const line = lines.find(l => l.startsWith(`"${column}" `));
      if (!line) throw new Error(`No definition generated for ${name}.${column}`);
      columns.push(`ALTER TABLE "${name}" ADD COLUMN ${line};`);
      constraints.push(
        ...lines.filter(l => l.startsWith("CONSTRAINT") && l.includes(`("${column}")`)).map(l => `ALTER TABLE "${name}" ADD ${l};`),
        ...all.filter(s => about(s) && s.includes(`("${column}")`)),
      );
    }
  }
  return [...creates, ...columns, ...constraints];
}
