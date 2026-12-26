/**
 * Adds what the code expects and an existing database lacks: missing tables, missing columns, and
 * links to tables it has just created. The one change it makes to an existing column is lifting
 * "required", where the code now allows it to be empty or no longer fills it in at all. It never
 * renames, retypes or drops anything, and no stored value changes. Where existing rows make a change
 * impossible it stops with the reason, before anything is written.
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
  const unfillable = new Set<string>(); // required, with nothing to fill it if the code leaves it out
  const found = await query("select table_name, column_name, is_nullable, column_default, is_identity from information_schema.columns where table_schema = 'public'");
  for (const r of found.rows) {
    if (r.is_nullable === "NO") required.add(`${r.table_name}.${r.column_name}`);
    if (r.is_nullable === "NO" && r.column_default === null && r.is_identity !== "YES") unfillable.add(`${r.table_name}.${r.column_name}`);
    if (!have.has(r.table_name)) have.set(r.table_name, new Set());
    have.get(r.table_name)!.add(r.column_name);
  }

  const creates: string[] = [];
  const columns: string[] = [];
  const constraints: string[] = [];
  const created = new Set(Object.values(schema).filter(v => is(v, PgTable))
    .map(v => getTableConfig(v as PgTable).name).filter(name => !have.has(name)));
  const hasRows = async (table: string, column?: string) =>
    (await query(`select 1 from "${table}"${column ? ` where "${column}" is not null` : ""} limit 1`)).rows.length > 0;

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

    // Columns an older version of the app required and this one never writes
    for (const column of Array.from(existing)) {
      if (!wanted.some(c => c.name === column) && unfillable.has(`${name}.${column}`)) {
        columns.push(`ALTER TABLE "${name}" ALTER COLUMN "${column}" DROP NOT NULL;`);
      }
    }

    // An existing column that links to a table only now being created
    for (const statement of all) {
      const link = statement.match(/FOREIGN KEY \("(\w+)"\) REFERENCES "public"\."(\w+)"/);
      if (!link || !statement.startsWith(`ALTER TABLE "${name}" ADD CONSTRAINT`) || !existing.has(link[1]) || !created.has(link[2])) continue;
      // Old values would point at nothing; leave those for db:verify to report
      if (!(await hasRows(name, link[1]))) constraints.push(statement);
    }

    const lines = create.split("\n").map(l => l.trim().replace(/,$/, ""));
    for (const column of wanted.map(c => c.name).filter(c => !existing.has(c))) {
      const line = lines.find(l => l.startsWith(`"${column}" `));
      if (!line) throw new Error(`No definition generated for ${name}.${column}`);
      if (/ NOT NULL/.test(line) && !/ DEFAULT | PRIMARY KEY|serial/.test(line) && await hasRows(name)) {
        throw new Error(`${name} has rows, and the new required column ${column} has no value to give them. Decide what those rows should hold first.`);
      }
      columns.push(`ALTER TABLE "${name}" ADD COLUMN ${line};`);
      constraints.push(
        ...lines.filter(l => l.startsWith("CONSTRAINT") && l.includes(`("${column}")`)).map(l => `ALTER TABLE "${name}" ADD ${l};`),
        ...all.filter(s => about(s) && s.includes(`("${column}")`)),
      );
    }
  }
  return [...creates, ...columns, ...constraints];
}
