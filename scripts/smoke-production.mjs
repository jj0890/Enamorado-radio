/**
 * Deploys the built app onto a throwaway database and checks that it starts when it should
 * and refuses when it should. Run `npm run build` first, then:
 *
 *   SMOKE_DATABASE_URL=postgres://user:password@127.0.0.1:5432/postgres npm run test:startup
 *
 * The Postgres must be on this machine. A new database is created for the run and dropped
 * afterwards. The app gets none of your environment settings, so it cannot reach any service.
 */
import assert from "node:assert/strict";
import { admin, password, database, environment, finish, freePort, withApp, cleanUp } from "./throwaway-app.mjs";

const ready = async url => {
  const response = await fetch(`${url}/ready`);
  return { status: response.status, ...(await response.json()) };
};
const passed = message => console.log(`  ok  ${message}`);

try {
  const release = await finish("npm", ["run", "release"]);
  assert.equal(release.code, 0, release.output);
  passed("an empty database is set up by the release command");

  await withApp(async url => {
    assert.deepEqual(await ready(url), {
      status: 200, ok: true, checks: { database: "ok", schema: "ok", storage: "ok", scheduler: "ok" },
    });
    passed("the app starts and reports ready");
    assert.match(await (await fetch(url)).text(), /id="root"/);
    for (const address of ["/api/episodes", "/api/schedule"]) assert.equal((await fetch(url + address)).status, 200, address);
    passed("the site and public listings load");
    const login = await fetch(`${url}/api/admin/login`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "smoke-admin", password }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    assert.equal((await fetch(`${url}/api/staff/me`, { headers: { cookie } })).status, 200);
    passed("the first administrator can sign in");
  });

  const noVolume = await finish("node", ["dist/index.js"], environment({ FILES_DIR: undefined, PORT: String(await freePort()) }));
  assert.equal(noVolume.code, 1, noVolume.output);
  assert.match(noVolume.output, /FILES_DIR/);
  passed("without a file volume the app refuses to start");

  await database.query(`insert into episodes (title, host_name, air_date, duration, audio_url, genre)
    values ('Smoke', 'Smoke', now(), 1, '', 'Smoke')`);
  await database.query("alter table episodes drop column genre");
  const broken = await finish("npm", ["run", "release"]);
  assert.notEqual(broken.code, 0, broken.output);
  assert.match(broken.output, /genre/);
  passed("an upgrade that cannot be applied fails the release");

  await withApp(async url => {
    const state = await ready(url);
    assert.equal(state.status, 503);
    assert.equal(state.checks.schema, "failed");
    assert.equal((await fetch(`${url}/health`)).status, 200);
    passed("a wrong database structure is reported by /ready, not /health");
  });

  const missing = Object.assign(new URL(admin), { pathname: "/no_such_database" }).href;
  const unreachable = await finish("npm", ["run", "release"], environment({ DATABASE_URL: missing }));
  assert.notEqual(unreachable.code, 0, unreachable.output);
  passed("an unreachable database fails the release");
} finally {
  await cleanUp();
}
console.log("Production startup checks passed.");
