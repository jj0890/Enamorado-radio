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
  const { registerMagazineRoutes } = await import("../server/magazineRoutes");
  const app = express();
  app.use(express.json());
  registerEditorialRoutes(app as any);
  registerMagazineRoutes(app as any);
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
  await h.db.delete(schema.editorialMedia);
  await h.db.delete(schema.contentMapping);
  await h.db.delete(schema.magazineSubmissions);
});

describe("editorial HTTP routes: empty database", () => {
  it("serves empty lists instead of failing", async () => {
    const reads: [string, string?][] = [
      ["/api/editorial/published"],
      ["/api/editorial/spotlights"],
      ["/api/editorial/projects", "editor"],
    ];
    for (const [path, role] of reads) {
      const res = await call("GET", path, { role });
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

// Gaps found by the deployment audit (see DEPLOYMENT_AUDIT.md).
const insertDraft = async () => {
  const [row] = await h.db.insert(schema.editorialProjects).values({
    title: "Secret draft", type: "essay", status: "planning", content: "<p>unreleased</p>",
  }).returning();
  return row;
};

// Anonymous gets 401; a signed-in role below editor, or one nobody defined, gets 403
async function expectEditorOnly(method: string, path: string, body?: unknown) {
  expect((await call(method, path, { body })).status, "anonymous").toBe(401);
  for (const role of ["viewer", "contributor", "intern"]) {
    expect((await call(method, path, { role, body })).status, role).toBe(403);
  }
}

describe("editorial HTTP routes: editor-only access", () => {
  it("GET /api/editorial/projects hides drafts from anonymous visitors", async () => {
    await insertDraft();
    await expectEditorOnly("GET", "/api/editorial/projects");
    expect(await (await call("GET", "/api/editorial/projects")).text()).not.toContain("Secret draft");
    for (const role of ["editor", "admin"]) {
      const list = await (await call("GET", "/api/editorial/projects", { role })).json();
      expect(list.map((p: any) => p.title), role).toEqual(["Secret draft"]);
    }
  });

  it("GET /api/editorial/projects/:id/revisions requires an editor session", async () => {
    const draft = await insertDraft();
    await h.db.insert(schema.editorialRevisions).values({ projectId: draft.id, label: "v1", content: "<p>older</p>" });
    const path = `/api/editorial/projects/${draft.id}/revisions`;
    await expectEditorOnly("GET", path);
    for (const role of ["editor", "admin"]) {
      const revisions = await (await call("GET", path, { role })).json();
      expect(revisions.map((r: any) => r.label), role).toEqual(["v1"]);
    }
  });

  it("DELETE /api/editorial/media/:id requires an editor session", async () => {
    const [media] = await h.db.insert(schema.editorialMedia).values({
      filename: "a.png", url: "data:image/png;base64,AA==", type: "image",
    }).returning();
    const path = `/api/editorial/media/${media.id}`;
    await expectEditorOnly("DELETE", path);
    expect(await h.db.select().from(schema.editorialMedia)).toHaveLength(1);
    expect((await call("DELETE", path, { role: "editor" })).status).toBe(200);
    expect(await h.db.select().from(schema.editorialMedia)).toHaveLength(0);
  });

  it("POST /api/editorial/projects/from-submission/:id requires an editor session", async () => {
    const [submission] = await h.db.insert(schema.magazineSubmissions).values({
      title: "Pitch", description: "A pitch", submitterHandle: "ana-lopez", category: "art",
    }).returning();
    const path = `/api/editorial/projects/from-submission/${submission.id}`;
    await expectEditorOnly("POST", path, {});
    expect(await h.db.select().from(schema.editorialProjects)).toHaveLength(0);
    const [untouched] = await h.db.select().from(schema.magazineSubmissions);
    expect(untouched.status).toBe("pending");

    const res = await call("POST", path, { role: "editor", body: {} });
    expect(res.status).toBe(201);
    expect((await res.json()).title).toBe("Spotlight: Ana Lopez");
  });

  it("POST /api/editorial/content-mapping requires an editor session", async () => {
    const body = { slots: [{ id: "editorial-hero", contentType: "essay", contentId: 1 }] };
    await expectEditorOnly("POST", "/api/editorial/content-mapping", body);
    expect(await h.db.select().from(schema.contentMapping)).toHaveLength(0);
    expect((await call("POST", "/api/editorial/content-mapping", { role: "editor", body })).status).toBe(200);
    expect(await h.db.select().from(schema.contentMapping)).toHaveLength(1);
  });

  it("POST /api/editorial/scrape-url requires an editor session", async () => {
    let forwarded = 0;
    const scraper = http.createServer((_req, res) => {
      forwarded++;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ metadata: { title: "Scraped" } }));
    });
    await new Promise<void>(r => scraper.listen(0, "127.0.0.1", () => r()));
    vi.stubEnv("SCRAPER_URL", `http://127.0.0.1:${(scraper.address() as AddressInfo).port}`);
    try {
      const body = { url: "https://example.com/post" };
      await expectEditorOnly("POST", "/api/editorial/scrape-url", body);
      expect(forwarded).toBe(0);
      const res = await call("POST", "/api/editorial/scrape-url", { role: "editor", body });
      expect(res.status).toBe(200);
      expect((await res.json()).title).toBe("Scraped");
      expect(forwarded).toBe(1);
    } finally {
      vi.unstubAllEnvs();
      await new Promise(r => scraper.close(r));
    }
  });

  it("GET /api/editorial/projects/:id and /calendar do not show drafts to anonymous visitors", async () => {
    const draft = await insertDraft();
    for (const path of [`/api/editorial/projects/${draft.id}`, "/api/editorial/calendar"]) {
      await expectEditorOnly("GET", path);
      for (const role of ["editor", "admin"]) {
        const res = await call("GET", path, { role });
        expect(res.status, `${role} ${path}`).toBe(200);
        expect(await res.text()).toContain("Secret draft");
      }
    }
  });

  it("public by-ID endpoints serve published and featured projects, never drafts", async () => {
    const draft = await insertDraft();
    const paths = [`/api/editorial/content/${draft.id}`, `/api/content/ep-${draft.id}`];
    for (const path of paths) expect((await call("GET", path)).status, path).toBe(404);
    for (const status of ["published", "featured"]) {
      await h.db.update(schema.editorialProjects).set({ status }).where(eq(schema.editorialProjects.id, draft.id));
      for (const path of paths) {
        const res = await call("GET", path);
        expect(res.status, `${status} ${path}`).toBe(200);
        expect((await res.json()).title).toBe("Secret draft");
      }
    }
  });

  it.todo("POST /api/editorial/scrape-url only forwards allowlisted URLs (hosts not yet decided)");
});
