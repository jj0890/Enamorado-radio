/**
 * Compares a database with what the code expects, and reports the differences.
 * It only reads. Repairs are a person's decision: db:upgrade covers missing tables and columns,
 * and nothing here alters or removes anything.
 *
 * Rules are matched by the columns they cover, not by name, so a database built by hand or by an
 * older tool passes when it enforces the same thing.
 */
import { is, SQL } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import * as appSchema from "../shared/schema";
import type { Query } from "./schemaUpgrade";

/** critical: the app can fail or lose an integrity rule. warning: worth a look. */
export interface Finding {
  severity: "critical" | "warning";
  table: string;
  problem: string;
}

/** The catalogue's spelling of a type the code declares. */
export function normaliseType(type: string): string {
  const lower = type.toLowerCase().replace(/\s*,\s*/g, ",");
  const size = lower.match(/\([^)]*\)/)?.[0] ?? "";
  const array = lower.includes("[]") ? "[]" : "";
  const words = lower.replace(/\([^)]*\)|\[\]/g, " ").replace(/\s+/g, " ").trim();
  const names: Record<string, string> = {
    serial: "integer", bigserial: "bigint", smallserial: "smallint", int: "integer", int4: "integer",
    int8: "bigint", bool: "boolean", varchar: "character varying", char: "character", decimal: "numeric",
    float4: "real", float8: "double precision", timestamp: "timestamp without time zone",
    timestamptz: "timestamp with time zone", time: "time without time zone",
  };
  const full = names[words] ?? words;
  // Postgres writes a time's precision inside the name: timestamp(3) without time zone
  const zoned = full.match(/^(timestamp|time) (with|without) time zone$/);
  return zoned ? `${zoned[1]}${size} ${zoned[2]} time zone${array}` : `${full}${size}${array}`;
}

const actionNames: Record<string, string> = { a: "no action", r: "restrict", c: "cascade", n: "set null", d: "set default" };
const key = (columns: string[]) => [...columns].sort().join(",");
/** A stored default such as 'admin'::text, as the bare value. */
const literal = (stored: string) => stored.replace(/::[a-z_ ]+(\[\])?$/i, "").replace(/^'([\s\S]*)'$/, "$1").replace(/''/g, "'");

export async function verifySchema(query: Query, schema: Record<string, unknown> = appSchema): Promise<Finding[]> {
  const rows = async (sql: string) => (await query(sql)).rows as any[];
  const inPublic = `join pg_class c on c.oid = REL join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'`;

  const columnRows = await rows(`
    select c.relname as table, a.attname as column, format_type(a.atttypid, a.atttypmod) as type,
           a.attnotnull as required, pg_get_expr(d.adbin, d.adrelid) as default, a.attidentity as identity
    from pg_attribute a ${inPublic.replace("REL", "a.attrelid")}
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped`);

  const columnNames = (relation: string, numbers: string) => `
    (select string_agg(x.attname, ',' order by k.ord) from unnest(${numbers}) with ordinality as k(num, ord)
      join pg_attribute x on x.attrelid = ${relation} and x.attnum = k.num)`;
  const constraintRows = await rows(`
    select c.relname as table, con.contype as kind, con.convalidated as validated,
           ${columnNames("con.conrelid", "con.conkey")} as columns,
           target.relname as target, ${columnNames("con.confrelid", "con.confkey")} as target_columns,
           con.confdeltype as on_delete, con.confupdtype as on_update
    from pg_constraint con ${inPublic.replace("REL", "con.conrelid")}
    left join pg_class target on target.oid = con.confrelid
    where con.contype in ('p', 'u', 'f')`);
  const indexRows = await rows(`
    select c.relname as table, i.indisunique as unique, i.indisvalid as valid, i.indpred is not null as partial,
           ${columnNames("i.indrelid", "i.indkey::smallint[]")} as columns
    from pg_index i ${inPublic.replace("REL", "i.indrelid")}`);

  const findings: Finding[] = [];
  const tables = new Set(columnRows.map(r => r.table as string));

  for (const value of Object.values(schema)) {
    if (!is(value, PgTable)) continue;
    const config = getTableConfig(value);
    const table = config.name;
    const report = (severity: Finding["severity"], problem: string) => findings.push({ severity, table, problem });
    if (!tables.has(table)) {
      report("critical", "table is missing");
      continue;
    }

    // ── Columns ──
    const actual = new Map(columnRows.filter(r => r.table === table).map(r => [r.column as string, r]));
    for (const column of config.columns) {
      const found = actual.get(column.name);
      if (!found) {
        report("critical", `column ${column.name} is missing`);
        continue;
      }
      const wantedType = normaliseType(column.getSQLType());
      if (normaliseType(found.type) !== wantedType) {
        report("critical", `column ${column.name} is ${found.type}, the code expects ${wantedType}`);
      }
      const required = column.notNull || column.primary;
      if (required && !found.required) report("critical", `column ${column.name} should be required but accepts empty values`);
      if (!required && found.required) report("critical", `column ${column.name} is required in the database but the code may leave it empty`);

      const generated = /serial$/.test(column.getSQLType());
      const wanted = column.default;
      if (!generated && wanted === undefined) continue;
      const hasDefault = found.default !== null || !!found.identity;
      if (!hasDefault) {
        report(required ? "critical" : "warning", `column ${column.name} has no default, so new rows ${required ? "are rejected" : "are left empty"}`);
      } else if (!generated && !is(wanted, SQL) && ["string", "number", "boolean"].includes(typeof wanted)
                 && literal(found.default) !== String(wanted)) {
        report("warning", `column ${column.name} defaults to ${found.default}, the code expects ${JSON.stringify(wanted)}`);
      }
    }
    for (const [name, found] of Array.from(actual)) {
      if (config.columns.some(c => c.name === name)) continue;
      if (found.required && found.default === null && !found.identity) {
        report("critical", `column ${name} is not used by the code but is required, so new rows are rejected`);
      }
    }

    // ── Primary key, unique rules and indexes ──
    const constraints = constraintRows.filter(r => r.table === table);
    const indexes = indexRows.filter(r => r.table === table && r.valid && !r.partial && r.columns);
    const primary = config.columns.filter(c => c.primary).map(c => c.name)
      .concat(config.primaryKeys.flatMap(p => p.columns.map(c => c.name)));
    if (primary.length && !constraints.some(c => c.kind === "p" && key(c.columns.split(",")) === key(primary))) {
      report("critical", `primary key on (${primary.join(", ")}) is missing`);
    }

    const uniques = [
      ...config.columns.filter(c => c.isUnique).map(c => [c.name]),
      ...config.uniqueConstraints.map(u => u.columns.map(c => c.name)),
      ...config.indexes.filter(i => i.config.unique).map(i => i.config.columns.map((c: any) => c.name as string)),
    ];
    for (const columns of uniques) {
      if (!indexes.some(i => i.unique && key(i.columns.split(",")) === key(columns))) {
        report("critical", `unique rule on (${columns.join(", ")}) is missing, so duplicates are accepted`);
      }
    }
    for (const index of config.indexes.filter(i => !i.config.unique)) {
      const columns = index.config.columns.map((c: any) => c.name as string);
      if (!indexes.some(i => i.columns === columns.join(","))) report("warning", `index on (${columns.join(", ")}) is missing`);
    }
    for (const index of indexes.filter(i => i.unique)) {
      const covered = key(index.columns.split(","));
      if (covered !== key(primary) && !uniques.some(u => key(u) === covered)) {
        report("warning", `the database also requires (${index.columns}) to be unique, which the code does not expect`);
      }
    }

    // ── Foreign keys ──
    for (const foreign of config.foreignKeys) {
      const { columns, foreignColumns, foreignTable } = foreign.reference();
      const from = columns.map(c => c.name);
      const to = getTableConfig(foreignTable).name;
      const toColumns = foreignColumns.map(c => c.name);
      const described = `link (${from.join(", ")}) → ${to}(${toColumns.join(", ")})`;
      const found = constraints.find(c => c.kind === "f" && c.columns === from.join(",")
        && c.target === to && c.target_columns === toColumns.join(","));
      if (!found) {
        report("critical", `${described} is not enforced`);
        continue;
      }
      if (!found.validated) report("warning", `${described} was never checked against existing rows`);
      for (const [when, wanted, code] of [["delete", foreign.onDelete, found.on_delete], ["update", foreign.onUpdate, found.on_update]] as const) {
        if (actionNames[code] !== (wanted ?? "no action")) {
          report("critical", `${described} does "${actionNames[code]}" on ${when}, the code expects "${wanted ?? "no action"}"`);
        }
      }
    }
  }
  return findings;
}
