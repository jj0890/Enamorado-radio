/**
 * Puts a marked record in every table, then asks for every address the server has as someone
 * who is not signed in. Fails if work that is not published comes back, or if contact details,
 * review notes or server paths do. Run `npm run build` first, then:
 *
 *   SMOKE_DATABASE_URL=postgres://user:password@127.0.0.1:5432/postgres npm run test:public
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { database, finish, withApp, cleanUp } from "./throwaway-app.mjs";

const PRIVATE = /(^|_)(email|notes|feedback|password|token|file_path|file_name|claim_token|reviewed_by|updated_by|target_playlist|rights|azura)/;

/** Every GET address declared in the server's source. */
async function addresses() {
  const found = new Set();
  for (const file of await readdir("server", { recursive: true })) {
    if (!file.endsWith(".ts")) continue;
    const source = await readFile(path.join("server", file), "utf8");
    for (const [, on, address] of source.matchAll(/\b(app|router)\.get\(\s*['"`](\/[^'"`]*)/g)) {
      if (on === "app" && address.startsWith("/api")) found.add(address);
      if (on === "router") for (const mount of ["/api/user", "/api/profiles"]) found.add((mount + address).replace(/\/$/, ""));
    }
  }
  return [...found];
}

/** One record per table, every text field saying which table and column it came from. */
async function seed(status) {
  const { rows } = await database.query(`select table_name t, column_name c, data_type d, udt_name u, column_default def
    from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`);
  const tables = {};
  for (const column of rows) if (!column.t.startsWith("_")) (tables[column.t] ||= []).push(column);
  await database.query(`truncate ${Object.keys(tables).map(t => `"${t}"`)} restart identity cascade`);

  const value = (t, c) => {
    if (c.c === "id" && c.def) return undefined;
    if (c.c === "status") return status(t);
    if (c.d === "ARRAY") return /int/.test(c.u) ? "{1}" : `{MARK.${t}.${c.c}}`;
    if (c.d.includes("json")) return JSON.stringify([{ mark: `MARK.${t}.${c.c}` }]);
    if (/int|numeric|double|real/.test(c.d)) return 1;
    if (c.d === "boolean") return false;
    if (/timestamp|date/.test(c.d)) return /deleted|approved|featured/.test(c.c) ? null : new Date();
    return `MARK.${t}.${c.c}`;
  };
  let waiting = Object.keys(tables), why = {};
  for (let round = 0; round < 6 && waiting.length; round++) { // parents before children
    const failed = [];
    for (const t of waiting) {
      const use = tables[t].map(c => [c.c, value(t, c)]).filter(([, v]) => v !== undefined);
      try {
        await database.query(`insert into "${t}" (${use.map(u => `"${u[0]}"`)}) values (${use.map((_, i) => `$${i + 1}`)})`, use.map(u => u[1]));
      } catch (error) {
        why[t] = error.message;
        failed.push(t);
        if (tables[t].some(c => c.c === "id" && c.def)) await database.query(`select setval(pg_get_serial_sequence('"${t}"', 'id'), 1, false)`);
      }
    }
    waiting = failed;
  }
  assert.deepEqual(waiting.map(t => `${t}: ${why[t]}`), [], "every table needs a marked record");
  return new Set(Object.entries(tables).filter(([, columns]) => columns.some(c => c.c === "status")).map(([t]) => t));
}

/** Every marker a signed-out visitor is sent, as [address, table, column]. */
async function visit(url, list) {
  const seen = new Map();
  for (const address of list) {
    const concrete = address.replace(/:\w+\??/g, part => /slug|handle|name/i.test(part) ? "MARK.x" : "1").replace(/\*.*$/, "1");
    for (const query of ["", "?status=all", "?status=pending", "?q=MARK&search=MARK"]) {
      const response = await fetch(url + concrete + query, { redirect: "manual", signal: AbortSignal.timeout(8000) }).catch(() => null);
      if (!response || response.status >= 300) continue;
      for (const [, table, column] of (await response.text()).matchAll(/MARK\.([a-z_]+)\.([a-z_]+)/g)) seen.set(`${address} ${table}.${column}`, [address, table, column]);
    }
  }
  return [...seen.values()];
}

const problems = [];
try {
  const release = await finish("npm", ["run", "release"]);
  assert.equal(release.code, 0, release.output);
  const list = await addresses();
  assert(list.length > 80, "the server's addresses were not found");

  await withApp(async url => {
    const missing = await fetch(`${url}/api/no-such-thing`, { method: "POST" });
    if (missing.status !== 404) problems.push(`an address that does not exist answered ${missing.status}, not 404`);

    const reviewed = await seed(t => (t === "episodes" || t === "guides" ? "draft" : "pending"));
    for (const [address, table, column] of await visit(url, list)) {
      if (reviewed.has(table)) problems.push(`${address} shows unpublished ${table}.${column}`);
    }
    // Then every state in which something may be shown: private details must stay behind
    for (const status of ["approved", "featured", "scheduled", "active"]) {
      await seed(t => (t === "episodes" || t === "guides" ? "published" : status));
      const shown = await visit(url, list);
      assert(shown.length, `nothing was returned for ${status} records, so the check proves nothing`);
      for (const [address, table, column] of shown) {
        if (PRIVATE.test(column)) problems.push(`${address} shows private ${table}.${column} (${status})`);
      }
    }

    // The forms that need no sign-in stop accepting after a while. Run last: it uses the allowance up.
    const post = address => fetch(url + address, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    for (const [allowance, addresses] of [
      [5, ["/api/public/mixes/upload"]],
      [5, ["/api/auth/signup"]],
      [20, ["/api/mixes", "/api/public/playlists", "/api/albums/suggest", "/api/magazine/submit", "/api/community-submissions"]],
    ]) {
      for (let i = 0; i < allowance; i++) {
        if ((await post(addresses[0])).status === 429) problems.push(`${addresses[0]} refused after only ${i} requests`);
      }
      for (const address of addresses) {
        const { status } = await post(address);
        if (status !== 429) problems.push(`${address} has no limit: request ${allowance + 1} answered ${status}`);
      }
    }
  });
  console.log(`Asked ${list.length} addresses as a signed-out visitor.`);
} finally {
  await cleanUp();
}

if (problems.length) {
  console.error(`${problems.length} problem(s):\n  ${problems.sort().join("\n  ")}`);
  process.exit(1);
}
console.log("Public data checks passed.");
