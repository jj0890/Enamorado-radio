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

// The acceptance journey: real sign-in, real routes, real SQL (in-memory Postgres).
// Only outside services are replaced. The steps run in order and share state.
const h = vi.hoisted(() => ({ db: null as any }));
vi.mock("../server/db", () => ({ get db() { return h.db; } }));
vi.mock("../server/storage", () => ({
  storage: {
    getAdminByUsername: async (username: string) =>
      (await h.db.select().from(schema.admins).where(eq(schema.admins.username, username)))[0],
  },
}));
vi.mock("../server/storage/r2", () => ({ isR2Configured: () => false, uploadToR2: vi.fn(), deleteFromR2: vi.fn() }));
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
  const cookie = res.headers.get("set-cookie")?.match(/radio_admin=[^;]+/)?.[0];
  return { status: res.status, cookie, body: await res.json().catch(() => null) as any };
}
const signIn = async (username: string, password: string) =>
  (await call("POST", "/api/admin/login", undefined, { username, password })).cookie!;

beforeAll(async () => {
  h.db = drizzle(new PGlite(), { schema });
  const { apply } = await pushSchema(schema, h.db);
  await apply();
  await h.db.insert(schema.admins).values({ username: "owner", password: "owner-test-password", role: "admin" });

  const auth = await import("../server/adminAuth");
  const { registerStaffRoutes } = await import("../server/staff/routes");
  const { registerEditorialRoutes } = await import("../server/editorialRouter");
  const { registerMagazineRoutes } = await import("../server/magazineRoutes");
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.post("/api/admin/login", auth.loginAdmin);
  registerStaffRoutes(app as any);
  registerEditorialRoutes(app as any);
  registerMagazineRoutes(app as any);
  server = http.createServer(app);
  await new Promise<void>(r => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => { await new Promise(r => server.close(r)); });

const BODY = [
  "<h2>The room</h2>",
  '<p>First <a href="https://example.com/mix">a link to the mix</a>.</p>',
  "<blockquote>We play what the city sounds like.</blockquote>",
  "<ul><li>One</li><li>Two</li></ul>",
  '<figure><img src="/uploads/editorial/room.jpg" alt="The room"><figcaption>Photo: Sam</figcaption></figure>',
].join("");

let owner = "", editor = "", editor2 = "", writer = "", stranger = "";
const ids: Record<string, number> = {};
let article: any;
const path = () => `/api/editorial/projects/${article.id}`;
const read = async (who = editor) => (article = (await call("GET", path(), who)).body);
const move = (who: string, status: string, extra: object = {}) =>
  call("PATCH", `${path()}/status`, who, { status, version: article.version, ...extra });

describe("an editor and a contributor make an article together", () => {
  it("1. an administrator creates a contributor and editors", async () => {
    owner = await signIn("owner", "owner-test-password");
    for (const [username, role, displayName] of [
      ["wren", "contributor", "Wren Ortiz"], ["edie", "editor", "Edie Vale"], ["ed2", "editor", "Second Editor"], ["other", "contributor", "Other Writer"],
    ]) {
      const made = await call("POST", "/api/staff", owner, { username, role, displayName });
      expect(made.status).toBe(201);
      ids[username] = made.body.account.id;
      const token = made.body.link.path.split("#token=")[1];
      expect((await call("POST", "/api/staff/setup", undefined, { token, password: `${username}-test-password` })).status).toBe(200);
    }
    writer = await signIn("wren", "wren-test-password");
    editor = await signIn("edie", "edie-test-password");
    editor2 = await signIn("ed2", "ed2-test-password");
    stranger = await signIn("other", "other-test-password");
  });

  it("2. an editor assigns an article", async () => {
    const made = await call("POST", "/api/editorial/projects", editor, { title: "West Side nights", type: "essay", assigneeId: ids.wren, editorialNotes: "PRIVATE-NOTE check venue" });
    expect(made.status).toBe(201);
    article = made.body;
    expect(article).toMatchObject({ status: "planning", assigneeId: ids.wren, assignedTo: "wren", author: "Wren Ortiz" });
    const mine = await call("GET", "/api/editorial/projects", writer);
    expect(mine.body.map((p: any) => p.title)).toEqual(["West Side nights"]);
    expect(JSON.stringify(mine.body)).not.toContain("PRIVATE-NOTE");
    expect((await call("GET", "/api/editorial/projects", stranger)).body).toEqual([]);
    expect((await call("GET", path(), stranger)).status).toBe(404);
    expect((await call("PATCH", path(), stranger, { title: "Mine now", version: article.version })).status).toBe(404);
  });

  it("3. the contributor writes it with images, links, quotes and lists", async () => {
    await read(writer);
    const saved = await call("PATCH", path(), writer, {
      version: article.version, content: BODY, description: "A night out.",
      // Fields a writer may not set are ignored
      editorialNotes: "overwritten", factChecked: true, scheduledAt: "2020-01-01T00:00:00Z", assigneeId: ids.other, status: "published",
    });
    expect(saved.status).toBe(200);
    const stored = (await h.db.select().from(schema.editorialProjects))[0];
    expect(stored).toMatchObject({ editorialNotes: "PRIVATE-NOTE check venue", factChecked: false, scheduledAt: null, assigneeId: ids.wren, status: "planning" });
    for (const tag of ["<h2>", "<a href", "<blockquote>", "<li>", "<img", "<figcaption>"]) expect(stored.content).toContain(tag);
  });

  it("4. the contributor saves, leaves and reopens it", async () => {
    writer = await signIn("wren", "wren-test-password");
    await read(writer);
    expect(article.content).toContain("We play what the city sounds like.");
    expect(article.description).toBe("A night out.");
    expect(article.editorialNotes).toBeUndefined();
  });

  it("5. the contributor submits it for review, and it enters the editors' queue", async () => {
    expect((await move(writer, "published")).status).toBe(403);
    expect((await move(writer, "ready")).status).toBe(403);
    expect((await call("POST", `${path()}/publish`, writer)).status).toBe(403);
    expect((await call("PATCH", `${path()}/schedule`, writer, { scheduledAt: "2020-01-01T00:00:00Z" })).status).toBe(403);
    expect((await move(writer, "in-review")).status).toBe(200);
    const queue = await call("GET", "/api/editorial/projects?status=in-review", editor);
    expect(queue.body.map((p: any) => p.id)).toEqual([article.id]);
    await read(writer);
    expect((await call("PATCH", path(), writer, { title: "Sneaky", version: article.version })).status).toBe(423);
  });

  it("6. the editor requests changes with private feedback", async () => {
    await read();
    expect((await move(editor, "changes-requested")).status).toBe(400);
    expect((await move(editor, "changes-requested", { feedback: "PRIVATE-FEEDBACK name the venue" })).status).toBe(200);
    await read(writer);
    expect(article.status).toBe("changes-requested");
    expect(article.reviewFeedback).toMatchObject([{ by: "Edie Vale", message: "PRIVATE-FEEDBACK name the venue" }]);
  });

  it("7. the contributor revises and resubmits", async () => {
    const revised = await call("PATCH", path(), writer, { version: article.version, content: BODY + "<p>At the Lonesome Rose.</p>" });
    expect(revised.status).toBe(200);
    article = revised.body;
    expect((await move(writer, "in-review")).status).toBe(200);
  });

  it("8. the editor copy-edits and schedules publication", async () => {
    await read();
    article = (await move(editor, "copy-edit")).body;
    article = (await call("PATCH", path(), editor, { version: article.version, title: "West Side Nights" })).body;
    article = (await move(editor, "ready")).body;
    expect(article).toMatchObject({ status: "ready", copyEditedBy: "Edie Vale" });
    expect(article.copyEditedAt).toBeTruthy();
    const scheduled = await call("PATCH", path(), editor, { version: article.version, scheduledAt: new Date(Date.now() + 60_000).toISOString() });
    expect(scheduled.status).toBe(200);
    expect((await call("GET", `/api/editorial/content/${article.id}`)).status).toBe(404);
  });

  it("9. it publishes exactly once", async () => {
    const { publishDueProjects } = await import("../server/editorial/publishing");
    const later = new Date(Date.now() + 120_000);
    const [first, second] = await Promise.all([publishDueProjects(h.db, later), publishDueProjects(h.db, later)]);
    expect([...first.published, ...second.published].map(p => p.id)).toEqual([article.id]);
    expect((await publishDueProjects(h.db, new Date(Date.now() + 600_000))).published).toEqual([]);
    const feed = await call("GET", "/api/published-content");
    expect(feed.body.filter((i: any) => i.title === "West Side Nights")).toHaveLength(1);
  });

  it("10. the public article shows the writing and none of the newsroom", async () => {
    for (const url of [`/api/editorial/content/${article.id}`, `/api/content/ep-${article.id}`, "/api/editorial/spotlights", "/api/published-content"]) {
      const res = await call("GET", url);
      expect(res.status, url).toBe(200);
      const text = JSON.stringify(res.body);
      expect(text, url).toContain("West Side Nights");
      for (const secret of ["PRIVATE-NOTE", "PRIVATE-FEEDBACK", "editorialNotes", "reviewFeedback", "assignedTo", "assigneeId"]) {
        expect(text, `${url} leaks ${secret}`).not.toContain(secret);
      }
    }
    const page = (await call("GET", `/api/editorial/content/${article.id}`)).body;
    expect(page.author).toBe("Wren Ortiz");
    expect(page.content).toContain("At the Lonesome Rose.");
  });

  it("11. an editor corrects the published article", async () => {
    await read();
    expect((await move(writer, "planning")).status).toBe(403); // writers cannot unpublish
    const fixed = await call("PATCH", path(), editor, { version: article.version, content: article.content + "<p>Correction: doors at nine.</p>" });
    expect(fixed.status).toBe(200);
    article = fixed.body;
    expect((await call("GET", `/api/editorial/content/${article.id}`)).body.content).toContain("doors at nine");
    expect((await call("PATCH", path(), writer, { version: article.version, title: "x" })).status).toBe(423);
  });

  it("12. two editing sessions cannot silently overwrite each other", async () => {
    const opened = (await read()).version;
    const first = await call("PATCH", path(), editor, { version: opened, description: "First editor's standfirst" });
    const second = await call("PATCH", path(), editor2, { version: opened, content: "<p>Second editor's rewrite</p>" });
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(second.body.savedBy).toBe("edie");
    expect(second.body.current.description).toBe("First editor's standfirst");
    await read();
    expect(article.content).toContain("doors at nine");

    // The rejected writing is kept and can be restored
    const revisions = (await call("GET", `${path()}/revisions`, editor)).body;
    const rejected = revisions.find((r: any) => r.label.startsWith("Unsaved copy"));
    expect(rejected).toMatchObject({ savedBy: "ed2", content: "<p>Second editor's rewrite</p>" });
    expect((await call("POST", `${path()}/restore/${rejected.id}`, editor2)).body.content).toContain("Second editor's rewrite");
    const before = revisions && (await call("GET", `${path()}/revisions`, editor)).body.find((r: any) => r.label === "Before restore");
    expect((await call("POST", `${path()}/restore/${before.id}`, editor)).body.content).toContain("doors at nine");

    // A stale status change is refused too, and a save without a version is not accepted
    expect((await call("PATCH", `${path()}/status`, editor, { status: "featured", version: opened })).status).toBe(409);
    expect((await call("PATCH", path(), editor, { title: "No version" })).status).toBe(428);
  });

  it("13. deactivating the contributor keeps the published byline", async () => {
    expect((await call("PATCH", `/api/staff/${ids.wren}`, owner, { active: false })).status).toBe(200);
    expect((await call("GET", "/api/editorial/projects", writer)).status).toBe(401);
    expect((await call("GET", `/api/editorial/content/${article.id}`)).body.author).toBe("Wren Ortiz");
    await read();
    expect(article.assignedTo).toBe("wren");
    // Saving keeps the existing assignment even though the account can't take new work
    expect((await call("PATCH", path(), editor, { version: article.version, assigneeId: ids.wren, description: "Still fine" })).status).toBe(200);
    expect((await call("POST", "/api/editorial/projects", editor, { title: "New", assigneeId: ids.wren })).status).toBe(400);
  });
});

describe("publishing rights for editors", () => {
  const fresh = async (title: string, extra: object = {}) =>
    (await call("POST", "/api/editorial/projects", editor, { title, type: "essay", content: "<p>Body</p>", ...extra })).body;
  const status = (who: string, p: any, to: string) =>
    call("PATCH", `/api/editorial/projects/${p.id}/status`, who, { status: to, version: p.version });

  it("publishes at once, unpublishes and features, with the publish step run every time", async () => {
    const made = await fresh("Editor's own");
    const live = await call("POST", `/api/editorial/projects/${made.id}/publish`, editor, { version: made.version });
    expect(live.body).toMatchObject({ status: "published" });
    const pulled = await status(editor, live.body, "planning");
    expect(pulled.status).toBe(200);
    expect((await call("GET", `/api/editorial/content/${made.id}`)).status).toBe(404);

    const featured = await status(editor, await fresh("Straight to featured"), "featured");
    expect(featured.body.status).toBe("featured");
    expect(featured.body.publishedAt).toBeTruthy();
  });

  it("refuses to publish over a change the editor has not seen", async () => {
    const made = await fresh("Moving target");
    await call("PATCH", `/api/editorial/projects/${made.id}`, editor2, { version: made.version, title: "Moved" });
    expect((await call("POST", `/api/editorial/projects/${made.id}/publish`, editor, { version: made.version })).status).toBe(409);
  });

  it("forgets the publish time when an approved article goes back a step", async () => {
    let p = await fresh("Pulled back");
    p = (await status(editor, p, "ready")).body;
    p = (await call("PATCH", `/api/editorial/projects/${p.id}`, editor, { version: p.version, scheduledAt: "2030-01-01T00:00:00Z" })).body;
    p = (await status(editor, p, "copy-edit")).body;
    expect(p.scheduledAt).toBeNull();
  });
});

describe("the staff inbox", () => {
  const inbox = async (who: string) => (await call("GET", "/api/staff/notifications", who)).body;
  const messages = async (who: string) => (await inbox(who)).items.map((n: any) => n.message);

  it("tells writers about assignments, feedback and publication, and editors about reviews", async () => {
    let p = (await call("POST", "/api/editorial/projects", editor, { title: "Inbox piece", type: "essay", assigneeId: ids.other, content: "<p>Body</p>" })).body;
    const step = async (who: string, status: string, extra: object = {}) =>
      (p = (await call("PATCH", `/api/editorial/projects/${p.id}/status`, who, { status, version: p.version, ...extra })).body);
    expect(await messages(stranger)).toContain('Edie Vale assigned you "Inbox piece"');

    await step(stranger, "in-review");
    expect(await messages(editor2)).toContain('Other Writer sent "Inbox piece" for review');
    expect(await messages(stranger)).not.toContain('Other Writer sent "Inbox piece" for review');

    await step(editor, "changes-requested", { feedback: "Tighten the opening" });
    expect(await messages(stranger)).toContain('Edie Vale asked for changes to "Inbox piece"');
    await call("POST", `/api/editorial/projects/${p.id}/publish`, editor);
    expect(await messages(stranger)).toContain('"Inbox piece" was published');
  });

  it("keeps each inbox private and counts what is unread", async () => {
    const mine = await inbox(stranger);
    expect(mine.unread).toBeGreaterThanOrEqual(3);
    await call("POST", "/api/staff/notifications/read", editor, { ids: [mine.items[0].id] });
    expect((await inbox(stranger)).unread).toBe(mine.unread); // someone else cannot mark it
    await call("POST", "/api/staff/notifications/read", stranger, {});
    expect((await inbox(stranger)).unread).toBe(0);
    expect((await call("GET", "/api/staff/notifications")).status).toBe(401);
  });

  it("hands each notice to an email sender once one is configured", async () => {
    const { setEmailSender } = await import("../server/notifications/inbox");
    const sent: string[] = [];
    await h.db.update(schema.admins).set({ email: "other@example.test" }).where(eq(schema.admins.id, ids.other));
    setEmailSender(async (to, subject) => { sent.push(`${to} ${subject}`); });
    await call("POST", "/api/editorial/projects", editor, { title: "By email", type: "essay", assigneeId: ids.other });
    setEmailSender(null);
    expect(sent).toEqual(['other@example.test Enamorado: Edie Vale assigned you "By email"']);
  });
});

describe("what the journey doesn't cover", () => {
  it("keeps an interview's magazine entry in step, and takes it down when unpublished", async () => {
    const made = (await call("POST", "/api/editorial/projects", owner, { title: "Talking shop", type: "interview", interviewee: "DJ Luz", content: "<p>Original answer</p>" })).body;
    await call("POST", `/api/editorial/projects/${made.id}/publish`, owner);
    const copy = async () => (await h.db.select().from(schema.magazineContent).where(eq(schema.magazineContent.title, "Talking shop")))[0]
      ?? (await h.db.select().from(schema.magazineContent))[0];
    const slug = (await copy()).slug;
    expect((await call("GET", `/api/content/${slug}`)).body.body).toContain("Original answer");
    expect((await call("GET", "/api/published-content")).body.filter((i: any) => i.title === "Talking shop")).toHaveLength(1);

    let current = (await call("GET", `/api/editorial/projects/${made.id}`, owner)).body;
    current = (await call("PATCH", `/api/editorial/projects/${made.id}`, owner, { version: current.version, content: "<p>Corrected answer</p>" })).body;
    expect((await call("GET", `/api/content/${slug}`)).body.body).toContain("Corrected answer");

    // The magazine copy is shown with the photo captions and credits kept on the article
    current = (await call("PATCH", `/api/editorial/projects/${made.id}`, owner, {
      version: current.version, images: ["/uploads/editorial/x.jpg"], coverImage: "/uploads/editorial/c.jpg",
      imageCaptions: { "/uploads/editorial/c.jpg": { caption: "At the desk" } }, credits: { photographer: "Sam Rivera" },
    })).body;
    for (const url of [`/api/content/${slug}`, `/api/content/slug/${slug}`, `/api/editorial/content/${made.id}`]) {
      const page = (await call("GET", url)).body;
      expect(page.credits, url).toEqual({ photographer: "Sam Rivera" });
      expect(page.imageCaptions["/uploads/editorial/c.jpg"].caption, url).toBe("At the desk");
    }

    await call("PATCH", `/api/editorial/projects/${made.id}/status`, owner, { status: "planning" });
    expect((await call("GET", `/api/content/${slug}`)).status).toBe(404);
  });

  it("keeps assignments made before accounts existed", async () => {
    await h.db.insert(schema.editorialProjects).values({ title: "Old typed name", type: "essay", assignedTo: "other" });
    await h.db.insert(schema.editorialProjects).values({ title: "Nobody's account", type: "essay", assignedTo: "Jamie (freelance)" });
    const theirs = (await call("GET", "/api/editorial/projects", stranger)).body.map((p: any) => p.title);
    expect(theirs).toContain("Old typed name");
    expect(theirs).not.toContain("Nobody's account");
    const all = (await call("GET", "/api/editorial/projects", editor)).body;
    const legacy = all.find((p: any) => p.title === "Nobody's account");
    const saved = await call("PATCH", `/api/editorial/projects/${legacy.id}`, editor, { version: legacy.version, assigneeId: null, description: "edited" });
    expect(saved.body.assignedTo).toBe("Jamie (freelance)");
  });

  it("shows contributors only their own uploads", async () => {
    await h.db.insert(schema.editorialMedia).values([
      { filename: "theirs.jpg", url: "/uploads/editorial/a.jpg", type: "image", uploadedBy: "edie" },
      { filename: "mine.jpg", url: "/uploads/editorial/b.jpg", type: "image", uploadedBy: "other" },
    ]);
    expect((await call("GET", "/api/editorial/media", stranger)).body.map((m: any) => m.filename)).toEqual(["mine.jpg"]);
    expect((await call("GET", "/api/editorial/media")).status).toBe(401);
    expect((await call("GET", "/api/editorial/media", editor)).body).toHaveLength(2);
  });
});
