import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import http from "http";
import express from "express";
import type { AddressInfo } from "net";
import { createRequire } from "module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import * as schema from "../shared/schema";

// Real Express routes + real SQL (in-memory Postgres). Only auth, storage and
// outbound notifications are replaced.
const h = vi.hoisted(() => ({ db: null as any }));
vi.mock("../server/db", () => ({ get db() { return h.db; } }));
vi.mock("../server/adminAuth", () => ({
  requireAdmin: (req: any, res: any, next: any) => {
    const role = req.headers["x-test-role"];
    if (!role) return res.status(401).json({ error: "unauthorized" });
    req.admin = { user: "tester", role };
    next();
  },
}));
vi.mock("../server/storage/r2", () => ({
  isR2Configured: () => false,
  uploadToR2: vi.fn(),
  deleteFromR2: vi.fn(),
}));
vi.mock("../server/notifications/discord", () => ({
  notifyMediaUpload: vi.fn().mockResolvedValue(undefined),
  notifyStatusChange: vi.fn().mockResolvedValue(undefined),
  notifyScheduledPublish: vi.fn().mockResolvedValue(undefined),
  notifyDiscord: vi.fn().mockResolvedValue(undefined),
}));

const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");

let server: http.Server;
let base = "";

const call = (method: string, path: string, opts: { role?: string; body?: unknown } = {}) =>
  fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(opts.role ? { "x-test-role": opts.role } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });

async function startApp() {
  const { registerEditorialRoutes } = await import("../server/editorialRouter");
  const app = express();
  app.use(express.json());
  registerEditorialRoutes(app as any);
  const s = http.createServer(app);
  await new Promise<void>(r => s.listen(0, "127.0.0.1", () => r()));
  return s;
}

beforeAll(async () => {
  h.db = drizzle(new PGlite(), { schema });
  const { apply } = await pushSchema(schema, h.db);
  await apply();
  server = await startApp();
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise(r => server.close(r));
});

beforeEach(async () => {
  await h.db.delete(schema.editorialRevisions);
  await h.db.delete(schema.editorialProjects);
  await h.db.delete(schema.magazineContent);
});

describe("editorial HTTP routes: empty database", () => {
  it("serves empty lists instead of failing", async () => {
    for (const path of ["/api/editorial/published", "/api/editorial/projects", "/api/editorial/spotlights"]) {
      const res = await call("GET", path);
      expect(res.status, path).toBe(200);
      expect(await res.json()).toEqual([]);
    }
  });
});

describe("editorial HTTP routes: authorization", () => {
  it("rejects anonymous writes", async () => {
    expect((await call("POST", "/api/editorial/projects", { body: { title: "x" } })).status).toBe(401);
    expect((await call("PATCH", "/api/editorial/projects/1", { body: { title: "x" } })).status).toBe(401);
    expect((await call("PATCH", "/api/editorial/projects/1/status", { body: { status: "ready" } })).status).toBe(401);
    expect((await call("POST", "/api/editorial/projects/1/publish")).status).toBe(401);
    expect((await call("POST", "/api/editorial/projects/1/restore/1")).status).toBe(401);
    expect((await call("POST", "/api/editorial/media/upload")).status).toBe(401);
  });

  it("does not let an editor publish or set privileged fields", async () => {
    const created = await (await call("POST", "/api/editorial/projects", {
      role: "editor", body: { title: "Editor draft", type: "essay", status: "published" },
    })).json();
    expect(created.status).toBe("planning");

    const patched = await (await call("PATCH", `/api/editorial/projects/${created.id}`, {
      role: "editor", body: { status: "published", publishedAt: "2020-01-01T00:00:00Z", title: "Renamed" },
    })).json();
    expect(patched.title).toBe("Renamed");
    expect(patched.status).toBe("planning");
    expect(patched.publishedAt).toBeNull();

    expect((await call("PATCH", `/api/editorial/projects/${created.id}/status`, { role: "editor", body: { status: "published" } })).status).toBe(403);
    expect((await call("POST", `/api/editorial/projects/${created.id}/publish`, { role: "editor" })).status).toBe(403);
  });
});

describe("editorial HTTP routes: draft to publication", () => {
  it("sanitizes on write, publishes, and exposes the article publicly", async () => {
    const created = await (await call("POST", "/api/editorial/projects", {
      role: "admin",
      body: { title: "First essay", type: "essay", content: "<p>Hello <b>world</b></p><script>alert(1)</script>" },
    })).json();
    expect(created.content).toBe("<p>Hello <b>world</b></p>");
    expect(created.wordCount).toBe(2);

    expect((await call("PATCH", `/api/editorial/projects/${created.id}/status`, { role: "admin", body: { status: "ready" } })).status).toBe(200);
    const pub = await call("POST", `/api/editorial/projects/${created.id}/publish`, { role: "admin" });
    expect(pub.status).toBe(200);

    const list = await (await call("GET", "/api/editorial/published")).json();
    expect(list.map((p: any) => p.title)).toEqual(["First essay"]);
    expect(list[0].publishedAt).toBeTruthy();
  });

  it("an untouched draft save leaves a legacy body byte-for-byte unchanged", async () => {
    const [row] = await h.db.insert(schema.editorialProjects).values({
      title: "Legacy", type: "essay", status: "planning", content: JSON.stringify([{ type: "paragraph", content: "legacy json" }]),
    }).returning();
    const res = await call("PATCH", `/api/editorial/projects/${row.id}`, { role: "admin", body: { title: "Legacy", content: row.content } });
    expect(res.status).toBe(200);
    const [after] = await h.db.select().from(schema.editorialProjects).where(eq(schema.editorialProjects.id, row.id));
    expect(after.content).toBe(row.content);
  });

  it("refuses to publish an unreadable body and keeps the status", async () => {
    const [row] = await h.db.insert(schema.editorialProjects).values({
      title: "Corrupt", type: "essay", status: "ready", content: "[not valid",
    }).returning();
    const res = await call("POST", `/api/editorial/projects/${row.id}/publish`, { role: "admin" });
    expect(res.status).toBe(422);
    const [after] = await h.db.select().from(schema.editorialProjects).where(eq(schema.editorialProjects.id, row.id));
    expect(after.status).toBe("ready");
  });

  it("data survives an application restart (new server instance, same database)", async () => {
    const created = await (await call("POST", "/api/editorial/projects", { role: "admin", body: { title: "Durable", type: "essay", content: "<p>kept</p>" } })).json();
    await call("PATCH", `/api/editorial/projects/${created.id}/status`, { role: "admin", body: { status: "ready" } });
    await call("POST", `/api/editorial/projects/${created.id}/publish`, { role: "admin" });

    const second = await startApp();
    const secondBase = `http://127.0.0.1:${(second.address() as AddressInfo).port}`;
    const list = await (await fetch(secondBase + "/api/editorial/published")).json();
    await new Promise(r => second.close(r));
    expect(list.map((p: any) => p.title)).toEqual(["Durable"]);
  });
});

// Known gaps found by the deployment audit (see DEPLOYMENT_AUDIT.md). These routes are
// currently reachable without a session; each todo becomes a real test when fixed.
describe("known authorization gaps", () => {
  it.todo("GET /api/editorial/projects hides drafts from anonymous visitors");
  it.todo("GET /api/editorial/projects/:id/revisions requires an admin session");
  it.todo("DELETE /api/editorial/media/:id requires an admin session");
  it.todo("POST /api/editorial/projects/from-submission/:id requires an admin session");
  it.todo("POST /api/editorial/content-mapping requires an admin session");
  it.todo("POST /api/editorial/scrape-url requires an admin session and an allowlisted scraper host");
});
