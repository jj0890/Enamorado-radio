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
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Pool, neonConfig } from "@neondatabase/serverless";
import WebSocket, { WebSocketServer } from "ws";

const admin = new URL(process.env.SMOKE_DATABASE_URL || "postgres://missing");
if (!["127.0.0.1", "localhost"].includes(admin.hostname)) {
  console.error("Set SMOKE_DATABASE_URL to a throwaway Postgres on this machine (127.0.0.1 or localhost).");
  process.exit(2);
}

// The app uses Neon's driver, which speaks over websockets: pass those on to Postgres
const bridge = new WebSocketServer({ host: "127.0.0.1", port: 0, path: "/v1" });
bridge.on("connection", socket => {
  const db = net.connect(Number(admin.port || 5432), admin.hostname);
  socket.on("message", data => db.write(data));
  db.on("data", data => socket.send(data));
  db.on("close", () => socket.close());
  db.on("error", () => socket.close());
  socket.on("close", () => db.destroy());
});
await new Promise(resolve => bridge.once("listening", resolve));
process.env.SMOKE_BRIDGE_PORT = String(bridge.address().port);
neonConfig.webSocketConstructor = WebSocket;
await import("./local-neon.mjs");

const name = `smoke_${Date.now()}`;
const databaseUrl = Object.assign(new URL(admin), { pathname: `/${name}` }).href;
const files = await mkdtemp(path.join(os.tmpdir(), "smoke-files-"));
const password = randomBytes(12).toString("hex");

/** Only what a deployment needs: nothing from the surrounding shell. */
const environment = (changes = {}) => {
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME,
    NODE_OPTIONS: `--import ${pathToFileURL(path.resolve("scripts/local-neon.mjs")).href}`,
    SMOKE_BRIDGE_PORT: process.env.SMOKE_BRIDGE_PORT,
    DATABASE_URL: databaseUrl, NODE_ENV: "production", FILES_DIR: files, STATION_MODE: "off",
    SESSION_SECRET: randomBytes(24).toString("hex"), ADMIN_USER: "smoke-admin", ADMIN_PASS: password,
    ...changes,
  };
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined));
};

function run(command, args, env) {
  const child = spawn(command, args, { env });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", data => { output += data; });
  const exited = new Promise(resolve => child.on("exit", code => resolve(code)));
  return { child, exited, output: () => output };
}

/** A command that should finish by itself. */
async function finish(command, args, env = environment()) {
  const process_ = run(command, args, env);
  const timer = setTimeout(() => process_.child.kill("SIGKILL"), 60_000);
  const code = await process_.exited;
  clearTimeout(timer);
  return { code, output: process_.output() };
}

const freePort = () => new Promise(resolve => {
  const server = net.createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

/** Starts the built app, runs the checks against it, and stops it. */
async function withApp(checks) {
  const port = await freePort();
  const app = run("node", ["dist/index.js"], environment({ PORT: String(port) }));
  const url = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; ; i++) {
      assert(app.child.exitCode === null && i < 120, "the app did not start");
      if (await fetch(`${url}/health`).then(r => r.ok, () => false)) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    await new Promise(resolve => setTimeout(resolve, 1500)); // first sign-in set-up
    await checks(url);
  } catch (error) {
    console.error(app.output().slice(-4000));
    throw error;
  } finally {
    app.child.kill("SIGKILL");
    await app.exited;
  }
}

const ready = async url => {
  const response = await fetch(`${url}/ready`);
  return { status: response.status, ...(await response.json()) };
};
const passed = message => console.log(`  ok  ${message}`);

const server = new Pool({ connectionString: admin.href });
await server.query(`create database ${name}`);
const database = new Pool({ connectionString: databaseUrl });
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
  await database.end().catch(() => {});
  await server.query(`drop database if exists ${name} with (force)`);
  await server.end();
  bridge.close();
  await rm(files, { recursive: true, force: true });
}
console.log("Production startup checks passed.");
