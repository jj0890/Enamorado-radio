import { describe, it, expect, beforeAll, vi } from "vitest";
import { createHmac, randomUUID } from "crypto";
import { readFileSync } from "fs";
import express from "express";
import cookieParser from "cookie-parser";
import http from "http";
import type { AddressInfo } from "net";

// The real route registration, login and role checks. Data and outside services
// are replaced, and no route handler is run.
const h = vi.hoisted(() => ({ accounts: new Map<string, any>() }));
vi.mock("../server/storage", () => ({
  storage: {
    getAdminByUsername: async (name: string) => h.accounts.get(name),
    getCurrentPlayback: async () => ({ title: "Now playing" }),
  },
}));
vi.mock("../server/db", () => ({ db: {} }));
vi.mock("../server/azuracastService", () => ({
  azuracastService: { initializeWithStorage: async () => {} },
}));
vi.mock("../server/backupManager", () => ({ backupManager: {} }));

type Role = "viewer" | "contributor" | "editor" | "admin";
const ROLES: Role[] = ["viewer", "contributor", "editor", "admin"];
// Radio permissions sit beside the editorial role; these two have no editorial access
const RADIO_ONLY = ["producer", "dj"] as const;
type Who = Role | (typeof RADIO_ONLY)[number];
const EVERYONE: Who[] = [...ROLES, ...RADIO_ONLY];

// Every write route that needs a staff login, with the lowest role allowed.
// A new write route must be added here or to PUBLIC_WRITES.
const ADMIN_WRITES = `
  delete /api/admin/albums/suggestions/:id
  post   /api/admin/residents
  patch  /api/admin/residents/:id
  delete /api/admin/residents/:id
  post   /api/admin/radio/go-live
  post   /api/admin/radio/return-to-auto
  post   /api/admin/radio/skip
  post   /api/current-playback
  post   /api/radio/current-track
  post   /api/admin/danger/clear-pending-mixes
  post   /api/admin/danger/reset-approvals
  post   /api/admin/danger/clear-all-mixes
  post   /api/admin/danger/clear-sessions
  post   /api/admin/danger/emergency-reset
  post   /api/mix/publish
  post   /api/mix/schedule
  post   /api/admin/backups
  post   /api/admin/backups/:backupId/restore
  delete /api/admin/backups/:backupId
  post   /api/admin/backfill-thumbnails
  patch  /api/mixes/:id/routing
  post   /api/mixes/:id/attach-file
  post   /api/mixes/:id/attach-url
  post   /api/azuracast/upload/:id
  post   /api/azuracast/process-mix/:id
  post   /api/azuracast/push/:id
  post   /api/admin/mixes/:id/push-azuracast
  post   /api/admin/route-mix/:id
  post   /api/resident-applications
  patch  /api/resident-applications/:id
  delete /api/resident-applications/:id
  post   /api/resident-applications/sync
  post   /api/resident-applications/sync/start
  post   /api/resident-applications/sync/stop
  patch  /api/admin/contributors/:id
  post   /api/admin/contributors/backfill
  post   /api/admin/settings
  delete /api/admin/settings/:key
  delete /api/editorial/projects/:id
  delete /api/magazine/content/:id
  delete /api/magazine/issues/:id
  post   /api/magazine/open-calls
  patch  /api/magazine/open-calls/:id
  delete /api/magazine/open-calls/:id
  post   /api/magazine/features
  patch  /api/magazine/features/:id
  delete /api/magazine/features/:id
  post   /api/magazine/pitches
  patch  /api/magazine/pitches/:id
  delete /api/magazine/pitches/:id
  delete /api/issues/:id
  post   /api/pitches
  patch  /api/pitches/:id
  delete /api/pitches/:id
  post   /api/open-calls
  patch  /api/open-calls/:id
  delete /api/open-calls/:id
  post   /api/contributors
  patch  /api/contributors/:id
  delete /api/contributors/:id
  post   /api/staff
  patch  /api/staff/:id
  post   /api/staff/:id/link
  post   /api/staff/residents/:id/invite
`;

const EDITOR_WRITES = `
  post   /api/editorial/projects/:id/publish
  post   /api/editor/hero-banners
  patch  /api/editor/hero-banners/:id
  post   /api/editor/hero-banners/:id/activate
  delete /api/editor/hero-banners/:id
  patch  /api/editor/playlists/:id/approve
  patch  /api/editor/playlists/:id/reject
  patch  /api/editor/playlists/:id/feature
  patch  /api/editor/playlists/:id
  delete /api/editor/playlists/:id
  post   /api/admin/albums/suggestions/:id/vote
  post   /api/admin/albums/suggestions/:id/accept
  post   /api/admin/albums/suggestions/:id/reject
  post   /api/admin/albums/suggestions/:id/backfill-spotify
  post   /api/admin/albums/suggestions/:id/notes
  post   /api/admin/albums/picks
  post   /api/admin/albums/picks/:month/items
  post   /api/admin/albums/picks/:month/publish
  delete /api/admin/albums/picks/:month
  patch  /api/admin/albums/pick-items/:id
  delete /api/admin/albums/pick-items/:id
  post   /api/admin/albums/year-end-lists
  patch  /api/admin/albums/year-end-lists/:slug
  post   /api/admin/albums/year-end-lists/:slug/items
  patch  /api/admin/albums/year-end-lists/:slug/items/:itemId
  delete /api/admin/albums/year-end-lists/:slug/items/:itemId
  post   /api/admin/albums/year-end-lists/:slug/publish
  post   /api/admin/mixes/:id/approve
  post   /api/admin/mixes/:id/feature
  put    /api/admin/mixes/:id/feature
  post   /api/mixes/:id/approve
  patch  /api/mixes/:id/status
  patch  /api/mixes/:id/artwork
  delete /api/mixes/:id
  delete /api/submissions/:id
  post   /api/admin/route-to-azuracast
  patch  /api/resident-applications/:id/status
  post   /api/guides
  patch  /api/editorial/projects/:id/schedule
  post   /api/editorial/projects/from-submission/:submissionId
  delete /api/editorial/media/:id
  post   /api/editorial/content-mapping
  post   /api/editorial/scrape-url
  post   /api/magazine/content
  patch  /api/magazine/content/:id
  post   /api/magazine/issues
  patch  /api/magazine/issues/:id
  post   /api/magazine/issues/:id/contents
  delete /api/magazine/issue-contents/:id
  patch  /api/magazine/submissions/:id/status
  post   /api/magazine/upload-image
  post   /api/issues
  patch  /api/issues/:id
`;

// Programming: administrators and radio producers, not editors
const PRODUCER_WRITES = `
  patch  /api/admin/episode-submissions/:id
  post   /api/admin/episode-submissions/:id/schedule-azuracast
  delete /api/admin/episode-submissions/:id
  post   /api/admin/episode/upload
  post   /api/admin/episode/:id/retry
  post   /api/admin/episode/:id/schedule
  post   /api/episodes
  post   /api/schedule
  post   /api/studio/programmes
  put    /api/studio/programmes/:id/hosts
  post   /api/studio/slots
  delete /api/studio/slots/:id
  post   /api/studio/submissions/:id/review
  post   /api/studio/submissions/:id/schedule
  post   /api/studio/submissions/:id/confirm-aired
  post   /api/studio/submissions/:id/did-not-air
  post   /api/studio/submissions/:id/publish
  post   /api/studio/submissions/:id/unpublish
`;

// Producers and DJs; which programme a DJ may touch is checked in the handler (see radio tests)
const RADIO_WRITES = `
  patch  /api/studio/programmes/:id
  post   /api/studio/submissions
  patch  /api/studio/submissions/:id
  post   /api/studio/submissions/:id/audio
  post   /api/studio/submissions/:id/artwork
  post   /api/studio/submissions/:id/submit
`;

// Open to every working account. Ownership is checked in the handler (see editorialRoutes and staffWorkflow tests)
// Every signed-in account, whatever its role, manages itself
const OWN_ACCOUNT_WRITES = `
  patch  /api/staff/me
  post   /api/staff/me/password
  post   /api/staff/notifications/read
`;

const CONTRIBUTOR_WRITES = `
  post   /api/editorial/projects
  patch  /api/editorial/projects/:id
  patch  /api/editorial/projects/:id/status
  post   /api/editorial/projects/:id/revisions
  post   /api/editorial/projects/:id/restore/:revisionId
  post   /api/editorial/media/upload
`;

// Writes open to visitors: sign-in, submissions, likes and view counts
const PUBLIC_WRITES = `
  post /api/admin/login
  post /api/admin/logout
  post /api/staff/setup
  post /api/staff/setup/check
  post /api/auth/signup
  post /api/auth/login
  post /api/auth/logout
  post /api/resident/login
  post /api/resident/logout
  post /api/mixes
  post /api/public/mixes/upload
  post /api/public/playlists
  post /api/playlists/:id/like
  post /api/albums/suggest
  post /api/magazine/submit
  post /api/community-submissions
  post /api/editorial/projects/:id/view
`;

// Writes under the separate resident login
const RESIDENT_WRITES = `
  post /api/resident/live-status
  post /api/resident/episode/submit
`;

// Deleting is refused inside the handler rather than by the route's middleware
const CHECKED_IN_HANDLER = ["delete /api/editorial/projects/:id"];

const list = (block: string) =>
  block.trim().split("\n").map(line => line.trim().split(/\s+/).join(" "));

const from = (minimum: Role): Who[] => ROLES.slice(ROLES.indexOf(minimum));
const staffWrites: [string, Who[]][] = [
  ...list(ADMIN_WRITES).map(route => [route, from("admin")] as [string, Who[]]),
  ...list(EDITOR_WRITES).map(route => [route, from("editor")] as [string, Who[]]),
  ...list(CONTRIBUTOR_WRITES).map(route => [route, from("contributor")] as [string, Who[]]),
  ...list(OWN_ACCOUNT_WRITES).map(route => [route, EVERYONE] as [string, Who[]]),
  ...list(PRODUCER_WRITES).map(route => [route, ["admin", "producer"]] as [string, Who[]]),
  ...list(RADIO_WRITES).map(route => [route, ["admin", "producer", "dj"]] as [string, Who[]]),
];

let app: express.Express;
const cookies = {} as Record<Who, string>;

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use(cookieParser());
  const { registerRoutes } = await import("../server/routes");
  await registerRoutes(app);

  // Disposable accounts, signed in through the real login handler
  const server = http.createServer(app);
  await new Promise<void>(r => server.listen(0, "127.0.0.1", () => r()));
  const { port } = server.address() as AddressInfo;
  for (const who of EVERYONE) {
    const radioRole = (RADIO_ONLY as readonly string[]).includes(who) ? who : null;
    const account = { username: `test-${who}-${randomUUID()}`, password: randomUUID(), role: radioRole ? "viewer" : who, radioRole };
    h.accounts.set(account.username, account);
    const res = await fetch(`http://127.0.0.1:${port}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(account),
    });
    expect(res.status).toBe(200);
    cookies[who] = decodeURIComponent(res.headers.get("set-cookie")!.match(/radio_admin=([^;]+)/)![1]);
  }
  await new Promise(r => server.close(r));
}, 60_000);

// Registered handlers for a "method /path" entry (a path can be registered twice)
const registrations = (route: string) => {
  const [method, path] = route.split(" ");
  return (app as any)._router.stack
    .filter((layer: any) => layer.route?.path === path && layer.route.methods[method])
    .map((layer: any) => layer.route.stack[0].handle);
};

/** Runs only the route's first middleware and reports what it decided. */
async function guard(handle: any, cookie?: string): Promise<number | "allowed"> {
  let outcome: number | "allowed" = 0;
  const res: any = {
    status(code: number) { outcome = code; return res; },
    json() { return res; },
    clearCookie() {},
  };
  await handle({ cookies: cookie ? { radio_admin: cookie } : {}, headers: {} }, res, () => { outcome = "allowed"; });
  return outcome;
}

describe("write routes", () => {
  it("are all listed as either staff-only or public", () => {
    const registered = new Set<string>();
    for (const layer of (app as any)._router.stack) {
      for (const method of Object.keys(layer.route?.methods ?? {})) {
        if (method !== "get") registered.add(`${method} ${layer.route.path}`);
      }
    }
    const listed = [...staffWrites.map(([route]) => route), ...list(PUBLIC_WRITES), ...list(RESIDENT_WRITES)];
    expect([...registered].sort()).toEqual([...listed].sort());
  });

  it("refuse anonymous, forged and expired sessions", async () => {
    const forge = (secret: string, exp: number) => {
      const payload = JSON.stringify({ user: "x", role: "admin", exp });
      const signature = createHmac("sha256", secret).update(payload).digest("base64");
      return Buffer.from(JSON.stringify({ payload, signature })).toString("base64");
    };
    const secret = process.env.SESSION_SECRET || "change-me-in-production";
    const bad = [undefined, "garbage", forge("wrong-secret", Date.now() + 60_000), forge(secret, Date.now() - 1000)];
    for (const [route] of staffWrites) {
      for (const handle of registrations(route)) {
        for (const cookie of bad) expect(await guard(handle, cookie), route).toBe(401);
      }
    }
  });

  it("keep resident routes closed to visitors and staff logins", async () => {
    // Retired outright by default; still closed to everyone else if the old sign-in is reopened
    for (const [setting, expected] of [[undefined, 410], ["on", 401]] as const) {
      if (setting) process.env.RESIDENT_LEGACY_LOGIN = setting;
      for (const route of list(RESIDENT_WRITES)) {
        for (const handle of registrations(route)) {
          expect(await guard(handle), route).toBe(expected);
          expect(await guard(handle, cookies.admin), route).toBe(expected);
        }
      }
    }
    delete process.env.RESIDENT_LEGACY_LOGIN;
  });

  it.each(EVERYONE)("allow a %s only what that role covers", async (who) => {
    for (const [route, allowed] of staffWrites) {
      const handles = registrations(route);
      expect(handles.length, route).toBeGreaterThan(0);
      for (const handle of handles) {
        // Deleting passes the door for editors and is refused inside (next test)
        const expected = allowed.includes(who) || (who === "editor" && CHECKED_IN_HANDLER.includes(route)) ? "allowed" : 403;
        expect(await guard(handle, cookies[who]), `${who}: ${route}`).toBe(expected);
      }
    }
  });

  it("refuse an editor who tries to delete a project", async () => {
    const server = http.createServer(app);
    await new Promise<void>(r => server.listen(0, "127.0.0.1", () => r()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const route of CHECKED_IN_HANDLER) {
      const [method, path] = route.split(" ");
      const res = await fetch(base + path.replace(":id", "1"), {
        method: method.toUpperCase(),
        headers: { Cookie: `radio_admin=${encodeURIComponent(cookies.editor)}` },
      });
      expect(res.status, route).toBe(403);
    }
    await new Promise(r => server.close(r));
  });

  it("keep station reads to producers", async () => {
    const reads = ["/api/admin/episode-submissions", "/api/admin/episode-submissions/:id", "/api/azuracast/test",
      "/api/azuracast/ready-files", "/api/azuracast/downloaded-files", "/api/azuracast/download-file/:filename"];
    for (const route of reads) {
      const handles = registrations(`get ${route}`);
      expect(handles.length, route).toBeGreaterThan(0);
      for (const handle of handles) {
        expect(await guard(handle), route).toBe(401);
        for (const who of ["editor", "dj"] as Who[]) expect(await guard(handle, cookies[who]), `${who}: ${route}`).toBe(403);
        expect(await guard(handle, cookies.producer), route).toBe("allowed");
      }
    }
  });

  it("keep newsroom-wide reads closed to contributors and viewers", async () => {
    const reads = ["/api/admin/stats", "/api/admin/settings", "/api/admin/backups", "/api/admin/residents",
      "/api/resident-applications", "/api/admin/episode-submissions", "/api/admin/mixes", "/api/magazine/pitches", "/api/staff"];
    for (const route of reads) {
      const handles = registrations(`get ${route}`);
      expect(handles.length, route).toBeGreaterThan(0);
      for (const handle of handles) {
        for (const role of ["viewer", "contributor"] as Role[]) {
          expect(await guard(handle, cookies[role]), `${role}: ${route}`).toBe(403);
        }
      }
    }
  });

  it("drop a session as soon as the account is deactivated or signed out everywhere", async () => {
    const handle = registrations("patch /api/staff/me")[0];
    const account = [...h.accounts.values()].find(a => a.role === "editor")!;
    expect(await guard(handle, cookies.editor)).toBe("allowed");
    account.active = false;
    expect(await guard(handle, cookies.editor)).toBe(401);
    account.active = true;
    account.sessionVersion = 1;
    expect(await guard(handle, cookies.editor)).toBe(401);
    delete account.sessionVersion;
  });

  it("apply the account's current role, not the one it signed in with", async () => {
    const handle = registrations("post /api/editorial/content-mapping")[0];
    const account = [...h.accounts.values()].find(a => a.role === "editor")!;
    account.role = "contributor";
    expect(await guard(handle, cookies.editor)).toBe(403);
    account.role = "editor";
  });

  it("leave the matching playback reads open to visitors", async () => {
    const server = http.createServer(app);
    await new Promise<void>(r => server.listen(0, "127.0.0.1", () => r()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const path of ["/api/current-playback", "/api/radio/current-track"]) {
      const res = await fetch(base + path);
      expect(res.status, path).toBe(200);
      expect((await res.json()).title).toBe("Now playing");
    }
    await new Promise(r => server.close(r));
  });

  it("in server/index.ts require an admin", () => {
    // index.ts starts the server when imported, so its routes are checked in source
    const source = readFileSync("server/index.ts", "utf8");
    const writes = source.match(/app\.(post|put|patch|delete)\([^\n]*/g) ?? [];
    expect(writes).toHaveLength(2);
    for (const line of writes) expect(line).toMatch(/^app\.\w+\('[^']+', requireRole\('admin'\), /);
  });
});
