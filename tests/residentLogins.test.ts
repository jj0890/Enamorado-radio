import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import http from "http";
import express from "express";
import cookieParser from "cookie-parser";
import type { AddressInfo } from "net";
import { createRequire } from "module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import * as schema from "../shared/schema";

// Residents moving from their own sign-in to staff accounts. Real routes and SQL; disposable
// accounts only. Steps run in order.
const h = vi.hoisted(() => {
  process.env.SESSION_SECRET = "test-secret";
  delete process.env.RESIDENT_LEGACY_LOGIN;
  return { db: null as any };
});
vi.mock("../server/db", () => ({ get db() { return h.db; } }));
vi.mock("../server/notifications/discord", () => ({
  notifyMediaUpload: vi.fn().mockResolvedValue(undefined),
  notifyStatusChange: vi.fn().mockResolvedValue(undefined),
  notifyScheduledPublish: vi.fn().mockResolvedValue(undefined),
  notifyDiscord: vi.fn().mockResolvedValue(undefined),
}));

const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");
let server: http.Server;
let base = "";

async function call(method: string, path: string, who?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(who ? { Cookie: who } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const cookies = res.headers.get("set-cookie") ?? "";
  return {
    status: res.status,
    cookie: cookies.match(/radio_(admin|resident)=[^;]+/)?.[0],
    body: (res.headers.get("content-type") ?? "").includes("json") ? await res.json() as any : null,
  };
}
const staffSignIn = async (username: string, password: string) =>
  (await call("POST", "/api/admin/login", undefined, { username, password })).cookie!;
const oldSignIn = (username: string, password: string) =>
  call("POST", "/api/resident/login", undefined, { username, password });
const withOldDoor = async <T>(run: () => Promise<T>) => {
  process.env.RESIDENT_LEGACY_LOGIN = "on";
  try { return await run(); } finally { delete process.env.RESIDENT_LEGACY_LOGIN; }
};
const accept = async (link: { path: string }, password: string) =>
  call("POST", "/api/staff/setup", undefined, { token: link.path.split("#token=")[1], password });
const desk = async (who: string) => (await call("GET", "/api/studio", who)).body;

let owner = "", editor = "", producer = "", maya = "", other = "";
let mayaProfile: any, soloProfile: any, mayaAccount: any, oldRecording: any, oldCookie = "";

beforeAll(async () => {
  h.db = drizzle(new PGlite(), { schema });
  await (await pushSchema(schema, h.db)).apply();
  await h.db.insert(schema.admins).values([
    { username: "owner", password: "owner-test-password", role: "admin" },
    { username: "edie", password: "edie-test-password", role: "editor" },
    { username: "pat", password: "pat-test-password", role: "viewer", radioRole: "producer" },
  ]);
  const profile = (username: string, displayName: string, showTitle: string | null) => ({
    username, displayName, showTitle, password: `${username}-old-password`,
    azuracastUsername: `${username}_live`, azuracastPassword: `${username}-stream-key`, mountPoint: `/live/${username}`,
  });
  [mayaProfile, soloProfile] = await h.db.insert(schema.residents)
    .values([profile("maya", "Maya Ruiz", "Night Garden"), profile("solo", "Solo", null)]).returning();
  // Work sent from the old resident pages: it knows the profile, not an account or a programme
  [oldRecording] = await h.db.insert(schema.episodeSubmissions)
    .values({ residentId: mayaProfile.id, residentName: "Maya Ruiz", title: "Old episode", genre: "Ambient", status: "pending" })
    .returning();
  await h.db.insert(schema.schedule).values({
    title: "Night Garden", hostName: "Maya Ruiz", residentId: mayaProfile.id, scheduledAt: new Date(Date.now() + 7_200_000), duration: 60,
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  const { registerRoutes } = await import("../server/routes");
  await registerRoutes(app);
  server = http.createServer(app);
  await new Promise<void>(r => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  owner = await staffSignIn("owner", "owner-test-password");
  editor = await staffSignIn("edie", "edie-test-password");
  producer = await staffSignIn("pat", "pat-test-password");
}, 60_000);

afterAll(async () => {
  delete process.env.RESIDENT_LEGACY_LOGIN;
  await new Promise(r => server.close(r));
});

describe("the old resident sign-in", () => {
  it("is shut unless it is deliberately reopened", async () => {
    const attempt = await oldSignIn("maya", "maya-old-password");
    expect(attempt.status).toBe(410);
    expect(attempt.cookie).toBeUndefined();
    expect((await call("GET", "/api/resident/auth")).body).toEqual({ authenticated: false, retired: true });

    // A cookie issued while it was open opens nothing once it is shut
    oldCookie = await withOldDoor(async () => (await oldSignIn("maya", "maya-old-password")).cookie!);
    expect(oldCookie).toMatch(/^radio_resident=/);
    for (const [method, path] of [
      ["GET", `/api/residents/${mayaProfile.id}`], ["GET", `/api/schedule/resident/${mayaProfile.id}`],
      ["GET", `/api/resident/episodes?residentId=${mayaProfile.id}`], ["POST", "/api/resident/live-status"],
      ["POST", "/api/resident/episode/submit"],
    ]) {
      expect((await call(method, path, oldCookie)).status, path).toBe(410);
    }
  });

  it("never sends a sign-in password back, and stores none for new profiles", async () => {
    const listed = await call("GET", "/api/admin/residents", owner);
    expect(listed.body).toHaveLength(2);
    expect(listed.body.every((r: any) => !("password" in r))).toBe(true);

    const made = await call("POST", "/api/admin/residents", owner, {
      username: "newdj", displayName: "New DJ", password: "typed-anyway", azuracastUsername: "newdj_live",
      azuracastPassword: "newdj-stream-key", mountPoint: "/live/newdj",
    });
    expect(made.status).toBe(200);
    expect(made.body).not.toHaveProperty("password");
    await call("PATCH", `/api/admin/residents/${made.body.id}`, owner, { password: "changed", bio: "Hi" });
    const [stored] = await h.db.select().from(schema.residents).where(eq(schema.residents.id, made.body.id));
    expect(stored.password).not.toContain("typed");
    expect(stored.password).not.toBe("changed");
    expect(stored.bio).toBe("Hi");
    await withOldDoor(async () => expect((await oldSignIn("newdj", stored.password)).status).toBe(401));
  });
});

describe("inviting a resident", () => {
  it("is for administrators only", async () => {
    for (const who of [undefined, editor, producer]) {
      expect([401, 403]).toContain((await call("GET", "/api/staff/residents", who)).status);
      expect([401, 403]).toContain((await call("POST", `/api/staff/residents/${mayaProfile.id}/invite`, who)).status);
    }
    expect((await call("GET", "/api/staff/residents", owner)).body.map((p: any) => Object.keys(p).sort())[0])
      .toEqual(["account", "displayName", "id", "isActive", "showTitle", "username"]);
  });

  it("leaves the old door working until the invitation is used", async () => {
    const invited = await call("POST", `/api/staff/residents/${mayaProfile.id}/invite`, owner, {});
    expect(invited.status).toBe(201);
    mayaAccount = invited.body.account;
    expect(mayaAccount).toMatchObject({
      username: "maya", role: "viewer", radioRole: "dj", residentId: mayaProfile.id, status: "invited",
    });
    expect((await call("POST", `/api/staff/residents/${mayaProfile.id}/invite`, owner, {})).status).toBe(409);
    await withOldDoor(async () => expect((await oldSignIn("maya", "maya-old-password")).status).toBe(200));

    expect((await accept(invited.body.link, "maya-new-password")).status).toBe(200);
    maya = await staffSignIn("maya", "maya-new-password");
  });

  it("then shuts the old door for that resident, even when it is reopened for others", async () => {
    await withOldDoor(async () => {
      expect((await oldSignIn("maya", "maya-old-password")).status).toBe(410);
      expect((await call("GET", `/api/residents/${mayaProfile.id}`, oldCookie)).status).toBe(410);
      expect((await oldSignIn("solo", "solo-old-password")).status).toBe(200);
    });
  });

  it("keeps the profile, its show, earlier recordings and bookings", async () => {
    const mine = await desk(maya);
    expect(mine.programmes.map((p: any) => p.title)).toEqual(["Night Garden"]);
    expect(mine.submissions.map((s: any) => s.id)).toEqual([oldRecording.id]);
    expect(mine.slots.map((s: any) => s.title)).toEqual(["Night Garden"]);
    expect(mine.streaming).toEqual({ username: "maya_live", password: "maya-stream-key", mountPoint: "/live/maya", canGoLive: true });
    const [kept] = await h.db.select().from(schema.residents).where(eq(schema.residents.id, mayaProfile.id));
    expect(kept).toMatchObject({ id: mayaProfile.id, displayName: "Maya Ruiz", showTitle: "Night Garden" });
  });

  it("tells them what producers decide about earlier work", async () => {
    const asked = await call("POST", `/api/studio/submissions/${oldRecording.id}/review`, producer, {
      decision: "changes", feedback: "Trim the first minute",
    });
    expect(asked.status).toBe(200);
    const inbox = (await call("GET", "/api/staff/notifications", maya)).body.items.map((n: any) => n.message);
    expect(inbox).toContain('"Old episode" needs changes');
  });

  it("gives nobody else that work or those streaming details", async () => {
    const invited = await call("POST", `/api/staff/residents/${soloProfile.id}/invite`, owner, { username: "solo" });
    await accept(invited.body.link, "solo-new-password");
    other = await staffSignIn("solo", "solo-new-password");
    const theirs = await desk(other);
    expect(theirs.submissions).toEqual([]);
    expect(theirs.programmes).toEqual([]);
    expect(theirs.streaming.username).toBe("solo_live");
    expect((await call("PATCH", `/api/studio/submissions/${oldRecording.id}`, other, { title: "Taken" })).status).toBe(404);
    expect((await desk(producer)).streaming).toBeNull();
    expect((await call("GET", "/api/editorial/projects", maya)).status).toBe(403);
    expect((await call("GET", "/api/staff", maya)).status).toBe(403);
  });

  it("links an account someone already has, one account to a profile", async () => {
    const [newdj] = await h.db.select().from(schema.residents).where(eq(schema.residents.username, "newdj"));
    const edie = (await call("GET", "/api/staff", owner)).body.find((a: any) => a.username === "edie");
    const link = (residentId: number | null) => call("PATCH", `/api/staff/${edie.id}`, owner, { residentId });
    expect((await link(mayaProfile.id)).status).toBe(409);
    expect((await link(9999)).status).toBe(404);
    expect((await link(newdj.id)).body.residentId).toBe(newdj.id);
    expect((await link(null)).body.residentId).toBeNull();
  });
});

describe("leaving", () => {
  it("switching the profile off removes access to its work", async () => {
    await call("PATCH", `/api/admin/residents/${mayaProfile.id}`, owner, { isActive: false });
    const mine = await desk(maya);
    expect(mine.submissions).toEqual([]);
    expect(mine.streaming).toBeNull();
    expect((await call("PATCH", `/api/studio/submissions/${oldRecording.id}`, maya, { title: "Still mine" })).status).toBe(404);
    await call("PATCH", `/api/admin/residents/${mayaProfile.id}`, owner, { isActive: true });
  });

  it("deactivating the account signs them out at once and keeps their credits", async () => {
    expect((await call("GET", "/api/studio", maya)).status).toBe(200);
    expect((await call("PATCH", `/api/staff/${mayaAccount.id}`, owner, { active: false })).status).toBe(200);
    expect((await call("GET", "/api/studio", maya)).status).toBe(401);
    expect((await call("POST", "/api/admin/login", undefined, { username: "maya", password: "maya-new-password" })).status).toBe(401);
    await withOldDoor(async () => expect((await oldSignIn("maya", "maya-old-password")).status).toBe(410));

    const [recording] = await h.db.select().from(schema.episodeSubmissions).where(eq(schema.episodeSubmissions.id, oldRecording.id));
    expect(recording).toMatchObject({ residentId: mayaProfile.id, residentName: "Maya Ruiz", title: "Old episode" });
    expect((await call("DELETE", `/api/admin/residents/${mayaProfile.id}`, owner)).status).toBe(409);
  });
});
