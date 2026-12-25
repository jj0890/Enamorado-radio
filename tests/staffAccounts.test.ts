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

// Real sign-in, account routes and SQL (in-memory Postgres).
const h = vi.hoisted(() => ({ db: null as any }));
vi.mock("../server/db", () => ({ get db() { return h.db; } }));
vi.mock("../server/storage", () => ({
  storage: {
    getAdminByUsername: async (username: string) =>
      (await h.db.select().from(schema.admins).where(eq(schema.admins.username, username)))[0],
  },
}));

const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");

let server: http.Server;
let base = "";

async function call(method: string, path: string, opts: { cookie?: string; body?: unknown } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(opts.cookie ? { Cookie: opts.cookie } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const cookie = res.headers.get("set-cookie")?.match(/radio_admin=[^;]+/)?.[0];
  return { status: res.status, cookie, body: await res.json().catch(() => null) as any };
}
const signIn = (username: string, password: string) =>
  call("POST", "/api/admin/login", { body: { username, password } });
const tokenIn = (path: string) => path.split("#token=")[1];

let admin = "";

beforeAll(async () => {
  h.db = drizzle(new PGlite(), { schema });
  const { apply } = await pushSchema(schema, h.db);
  await apply();
  // An account from before passwords were hashed
  await h.db.insert(schema.admins).values({ username: "boss", password: "legacy-plain-pass", role: "admin" });

  const { registerStaffRoutes } = await import("../server/staff/routes");
  const auth = await import("../server/adminAuth");
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.post("/api/admin/login", auth.loginAdmin);
  app.get("/api/admin/auth", auth.checkAuth);
  registerStaffRoutes(app as any);
  server = http.createServer(app);
  await new Promise<void>(r => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  admin = (await signIn("boss", "legacy-plain-pass")).cookie!;
});

afterAll(async () => { await new Promise(r => server.close(r)); });

const row = async (username: string) =>
  (await h.db.select().from(schema.admins).where(eq(schema.admins.username, username)))[0];

describe("passwords", () => {
  it("keep old accounts working without rewriting what is stored", async () => {
    expect(admin).toBeTruthy();
    expect((await row("boss")).password).toBe("legacy-plain-pass");
  });

  it("are hashed when changed, and the change signs out other sessions", async () => {
    const other = (await signIn("boss", "legacy-plain-pass")).cookie!;
    expect((await call("POST", "/api/staff/me/password", { cookie: admin, body: { currentPassword: "wrong", newPassword: "a-much-better-one" } })).status).toBe(400);
    expect((await call("POST", "/api/staff/me/password", { cookie: admin, body: { currentPassword: "legacy-plain-pass", newPassword: "short" } })).status).toBe(400);
    const changed = await call("POST", "/api/staff/me/password", { cookie: admin, body: { currentPassword: "legacy-plain-pass", newPassword: "a-much-better-one" } });
    expect(changed.status).toBe(200);
    expect((await row("boss")).password).toMatch(/^scrypt\$/);
    expect((await call("GET", "/api/staff", { cookie: other })).status).toBe(401);
    admin = changed.cookie!;
    expect((await call("GET", "/api/staff", { cookie: admin })).status).toBe(200);
    expect((await signIn("boss", "legacy-plain-pass")).status).toBe(401);
  });
});

describe("inviting and managing staff", () => {
  let invite = "";
  let id = 0;

  it("creates an account that cannot be used until its link is opened", async () => {
    const made = await call("POST", "/api/staff", { cookie: admin, body: { username: "ana", displayName: "Ana R.", email: "ana@example.test", role: "contributor" } });
    expect(made.status).toBe(201);
    expect(made.body.account).toMatchObject({ status: "invited", role: "contributor" });
    expect(JSON.stringify(made.body)).not.toContain("password");
    invite = tokenIn(made.body.link.path);
    id = made.body.account.id;
    const stored = await h.db.select().from(schema.staffTokens);
    expect(stored.map((t: any) => t.tokenHash)).not.toContain(invite);
    expect((await signIn("ana", "")).status).toBe(401);
    expect((await signIn("ana", "invited$")).status).toBe(401);
  });

  it("refuses duplicate usernames and unknown roles", async () => {
    expect((await call("POST", "/api/staff", { cookie: admin, body: { username: "ANA", displayName: "x", role: "editor" } })).status).toBe(409);
    expect((await call("POST", "/api/staff", { cookie: admin, body: { username: "zed", displayName: "x", role: "owner" } })).status).toBe(400);
  });

  it("lets the link set a password exactly once", async () => {
    expect((await call("POST", "/api/staff/setup/check", { body: { token: invite } })).body).toEqual({ username: "ana", purpose: "invite" });
    expect((await call("POST", "/api/staff/setup", { body: { token: invite, password: "short" } })).status).toBe(400);
    expect((await call("POST", "/api/staff/setup", { body: { token: invite, password: "ana-first-password" } })).status).toBe(200);
    expect((await call("POST", "/api/staff/setup", { body: { token: invite, password: "someone-else-entirely" } })).status).toBe(410);
    expect((await signIn("ana", "ana-first-password")).status).toBe(200);
  });

  it("keeps contributors out of account management", async () => {
    const ana = (await signIn("ana", "ana-first-password")).cookie!;
    expect((await call("GET", "/api/staff", { cookie: ana })).status).toBe(403);
    expect((await call("PATCH", `/api/staff/${id}`, { cookie: ana, body: { role: "admin" } })).status).toBe(403);
    expect((await call("POST", `/api/staff/${id}/link`, { cookie: ana })).status).toBe(403);
    expect((await call("GET", "/api/staff/assignable", { cookie: ana })).status).toBe(403);
    // Editing their own profile cannot change their role or access
    await call("PATCH", "/api/staff/me", { cookie: ana, body: { bio: "Writes about cumbia", role: "admin", active: false } });
    expect(await row("ana")).toMatchObject({ bio: "Writes about cumbia", role: "contributor", active: true });
  });

  it("gives editors names to assign without private details", async () => {
    const res = await call("GET", "/api/staff/assignable", { cookie: admin });
    expect(res.body.map((a: any) => a.username)).toContain("ana");
    expect(JSON.stringify(res.body)).not.toContain("example.test");
  });

  it("applies a role change and a deactivation to sessions already open", async () => {
    const ana = (await signIn("ana", "ana-first-password")).cookie!;
    await call("PATCH", `/api/staff/${id}`, { cookie: admin, body: { role: "editor" } });
    expect((await call("GET", "/api/staff/me", { cookie: ana })).status).toBe(401);

    const again = (await signIn("ana", "ana-first-password")).cookie!;
    const off = await call("PATCH", `/api/staff/${id}`, { cookie: admin, body: { active: false } });
    expect(off.body.status).toBe("deactivated");
    expect((await call("GET", "/api/staff/me", { cookie: again })).status).toBe(401);
    expect((await signIn("ana", "ana-first-password")).status).toBe(401);
    expect((await call("POST", `/api/staff/${id}/link`, { cookie: admin })).status).toBe(400);
    expect(await row("ana")).toBeTruthy();
  });

  it("issues reset links that replace earlier ones and expire", async () => {
    await call("PATCH", `/api/staff/${id}`, { cookie: admin, body: { active: true } });
    const first = (await call("POST", `/api/staff/${id}/link`, { cookie: admin })).body;
    expect(first.purpose).toBe("reset");
    const second = (await call("POST", `/api/staff/${id}/link`, { cookie: admin })).body;
    expect((await call("POST", "/api/staff/setup/check", { body: { token: tokenIn(first.path) } })).status).toBe(410);
    await h.db.update(schema.staffTokens).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await call("POST", "/api/staff/setup", { body: { token: tokenIn(second.path), password: "too-late-password" } })).status).toBe(410);
  });

  it("expires an invitation, and a fresh one replaces it", async () => {
    const made = await call("POST", "/api/staff", { cookie: admin, body: { username: "late", displayName: "Late Joiner", role: "contributor" } });
    expect(made.body.link).toMatchObject({ purpose: "invite", expiresInHours: 72 });
    const [stored] = (await h.db.select().from(schema.staffTokens)).filter((t: any) => t.adminId === made.body.account.id);
    expect(stored.expiresAt.getTime() - Date.now()).toBeGreaterThan(71 * 3600_000);
    await h.db.update(schema.staffTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.staffTokens.id, stored.id));
    expect((await call("POST", "/api/staff/setup", { body: { token: tokenIn(made.body.link.path), password: "arrived-too-late" } })).status).toBe(410);

    const again = await call("POST", `/api/staff/${made.body.account.id}/link`, { cookie: admin });
    expect(again.body.purpose).toBe("invite");
    expect((await call("POST", "/api/staff/setup", { body: { token: tokenIn(again.body.path), password: "arrived-on-time" } })).status).toBe(200);
  });

  it("cancels outstanding links on deactivation, and a completed reset signs out old sessions", async () => {
    const id = (await row("late")).id;
    const session = (await signIn("late", "arrived-on-time")).cookie!;
    const reset = (await call("POST", `/api/staff/${id}/link`, { cookie: admin })).body;
    await call("PATCH", `/api/staff/${id}`, { cookie: admin, body: { active: false } });
    await call("PATCH", `/api/staff/${id}`, { cookie: admin, body: { active: true } });
    expect((await call("POST", "/api/staff/setup", { body: { token: tokenIn(reset.path), password: "from-before-leaving" } })).status).toBe(410);

    const next = (await call("POST", `/api/staff/${id}/link`, { cookie: admin })).body;
    expect((await call("POST", "/api/staff/setup", { body: { token: tokenIn(next.path), password: "a-brand-new-password" } })).status).toBe(200);
    expect((await call("GET", "/api/staff/me", { cookie: session })).status).toBe(401);
    expect((await signIn("late", "arrived-on-time")).status).toBe(401);
    expect((await signIn("late", "a-brand-new-password")).status).toBe(200);
  });

  it("never leaves the site without an administrator", async () => {
    const boss = await row("boss");
    expect((await call("PATCH", `/api/staff/${boss.id}`, { cookie: admin, body: { active: false } })).status).toBe(400);
    expect((await call("PATCH", `/api/staff/${boss.id}`, { cookie: admin, body: { role: "editor" } })).status).toBe(400);
  });
});
