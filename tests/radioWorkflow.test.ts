import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import http from "http";
import express from "express";
import cookieParser from "cookie-parser";
import type { AddressInfo } from "net";
import { createRequire } from "module";
import { rm } from "fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import * as schema from "../shared/schema";
import { createStation, syntheticAudio, STATION_URL } from "./support/simulatedStation";

// Radio from invitation to archive: real sign-in, routes, SQL and station code. The station,
// its SFTP door and Discord are simulated. Nothing leaves this machine. Steps run in order.
const h = vi.hoisted(() => {
  process.env.SESSION_SECRET = "test-secret";
  process.env.STATION_MODE = "test";
  process.env.AZURACAST_BASE_URL = "http://station.sim";
  process.env.AZURACAST_API_KEY = "simulated";
  process.env.AZURACAST_STATION_ID = "1";
  process.env.AZURACAST_STATION_SLUG = "test_station";
  process.env.SFTP_HOST = "station.sim";
  process.env.SFTP_USER = "simulated";
  process.env.SFTP_PASS = "simulated";
  process.env.FILES_DIR = `${process.env.TMPDIR || "/tmp"}/radio-test-${process.pid}-${Date.now()}`;
  return { db: null as any, station: null as any };
});
vi.mock("../server/db", () => ({ get db() { return h.db; } }));
vi.mock("ssh2-sftp-client", () => ({
  default: class {
    async connect() {}
    async mkdir() {}
    async put(_local: string, remote: string) { await h.station.put(remote); }
    async end() {}
  },
}));
vi.mock("../server/notifications/discord", () => ({
  notifyMediaUpload: vi.fn().mockResolvedValue(undefined),
  notifyStatusChange: vi.fn().mockResolvedValue(undefined),
  notifyScheduledPublish: vi.fn().mockResolvedValue(undefined),
  notifyDiscord: vi.fn().mockResolvedValue(undefined),
}));

const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");
const realFetch = globalThis.fetch;
const station = createStation();
h.station = station;

let server: http.Server;
let base = "";

async function call(method: string, path: string, who?: string, body?: unknown) {
  const form = body instanceof FormData;
  const res = await realFetch(base + path, {
    method,
    headers: { ...(form ? {} : { "Content-Type": "application/json" }), ...(who ? { Cookie: who } : {}) },
    body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
  });
  const cookie = res.headers.get("set-cookie")?.match(/radio_admin=[^;]+/)?.[0];
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, cookie, type, body: type.includes("json") ? await res.json() as any : Buffer.from(await res.arrayBuffer()) as any };
}
const signIn = async (username: string, password: string) =>
  (await call("POST", "/api/admin/login", undefined, { username, password })).cookie!;
const file = (name: string, content: Buffer, type: string) => {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(content)], { type }), name);
  return form;
};

beforeAll(async () => {
  vi.stubGlobal("fetch", (url: any, init?: any) =>
    String(url).startsWith(STATION_URL) ? station.fetch(String(url), init) : realFetch(url, init));
  h.db = drizzle(new PGlite(), { schema });
  await (await pushSchema(schema, h.db)).apply();
  await h.db.insert(schema.admins).values({ username: "owner", password: "owner-test-password", role: "admin" });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  const { registerRoutes } = await import("../server/routes");
  await registerRoutes(app);
  server = http.createServer(app);
  await new Promise<void>(r => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await new Promise(r => server.close(r));
  await rm(process.env.FILES_DIR!, { recursive: true, force: true });
});

let owner = "", producer = "", dj = "", otherDj = "", editor = "";
const ids: Record<string, number> = {};
let programme: any, slot: any, recording: any, episodeId = 0;
const path = (suffix = "") => `/api/studio/submissions/${recording.id}${suffix}`;
const desk = async (who: string) => (await call("GET", "/api/studio", who)).body;
const inbox = async (who: string) => (await call("GET", "/api/staff/notifications", who)).body.items.map((n: any) => n.message);
const HOUR = 3600_000;

describe("radio, from invitation to archive", () => {
  it("1. an administrator creates a radio producer and a DJ", async () => {
    owner = await signIn("owner", "owner-test-password");
    const invite = async (username: string, displayName: string, role: string, radioRole: string | null) => {
      const made = await call("POST", "/api/staff", owner, { username, displayName, role, radioRole });
      expect(made.status).toBe(201);
      ids[username] = made.body.account.id;
      const token = made.body.link.path.split("#token=")[1];
      expect((await call("POST", "/api/staff/setup", undefined, { token, password: `${username}-password-1` })).status).toBe(200);
      return signIn(username, `${username}-password-1`);
    };
    producer = await invite("pat", "Pat Producer", "viewer", "producer");
    dj = await invite("dee", "DJ Dee", "viewer", "dj");
    otherDj = await invite("rio", "Rio Rival", "viewer", "dj");
    editor = await invite("edie", "Edie Editor", "editor", null);

    // Radio roles open the desk and nothing editorial; editors get no radio powers
    expect((await call("GET", "/api/editorial/projects", producer)).status).toBe(403);
    expect((await call("GET", "/api/studio", editor)).status).toBe(403);
    expect((await call("POST", "/api/studio/programmes", dj, { title: "Mine" })).status).toBe(403);
  });

  it("2. the producer assigns a programme to the DJ and books a broadcast", async () => {
    programme = (await call("POST", "/api/studio/programmes", producer, { title: "Southside Sundays", genre: "Cumbia" })).body;
    expect((await call("PUT", `/api/studio/programmes/${programme.id}/hosts`, producer, { adminIds: [ids.dee] })).status).toBe(200);
    expect((await call("PUT", `/api/studio/programmes/${programme.id}/hosts`, producer, { adminIds: [ids.edie] })).status).toBe(400);
    const made = await call("POST", "/api/studio/slots", producer, {
      showId: programme.id, startsAt: new Date(Date.now() + 2 * HOUR).toISOString(), durationMinutes: 60, format: "prerecorded",
    });
    expect(made.status).toBe(201);
    slot = made.body;
  });

  it("3. the DJ sees the programme and the upcoming broadcast", async () => {
    const mine = await desk(dj);
    expect(mine.programmes.map((p: any) => p.title)).toEqual(["Southside Sundays"]);
    expect(mine.slots.map((s: any) => s.id)).toEqual([slot.id]);
    expect(mine.people).toEqual([]);
    expect(await inbox(dj)).toContain('You\'re now hosting "Southside Sundays"');
  });

  it("4. the DJ submits a recording with its details", async () => {
    const made = await call("POST", "/api/studio/submissions", dj, {
      showId: programme.id, slotId: slot.id, title: "Episode 1: First Light", description: "An hour of slow cumbia.",
      guests: ["MC Lupita"], artworkCredit: "Photo: Sam Rivera",
      tracklist: [{ time: "0:00", artist: "Los Vecinos", title: "Primera" }, { time: "4:10", artist: "Nube", title: "Segunda" }],
      rightsNotes: "Guest agreed to be recorded.",
    });
    expect(made.status).toBe(201);
    recording = made.body;
    expect(recording).toMatchObject({ status: "draft", residentName: "DJ Dee", hasAudio: false });

    const early = await call("POST", path("/submit"), dj);
    expect(early.status).toBe(400);
    expect(early.body.error).toContain("the recording");
    expect((await call("POST", path("/audio"), dj, file("notes.txt", Buffer.from("x"), "text/plain"))).status).toBe(400);
    expect((await call("POST", path("/audio"), dj, file("episode-one.wav", syntheticAudio(), "audio/wav"))).body.hasAudio).toBe(true);
    expect((await call("POST", path("/artwork"), dj, file("cover.png", Buffer.from("png"), "image/png"))).body.coverArtUrl).toMatch(/^\/artwork\//);
    await call("PATCH", path(), dj, { rightsConfirmed: true });
    const sent = await call("POST", path("/submit"), dj);
    expect(sent.body.status).toBe("pending");
    expect(sent.body).not.toHaveProperty("audioFilePath");
    expect(await inbox(producer)).toContain('DJ Dee sent "Episode 1: First Light" for approval');
    expect((await call("PATCH", path(), dj, { title: "Sneaky edit" })).status).toBe(423);
  });

  it("5. the producer listens and asks for changes", async () => {
    const heard = await call("GET", path("/audio"), producer);
    expect(heard.status).toBe(200);
    expect(heard.body.subarray(0, 4).toString()).toBe("RIFF");
    expect((await call("POST", path("/review"), producer, { decision: "changes" })).status).toBe(400);
    const asked = await call("POST", path("/review"), producer, { decision: "changes", feedback: "Name the second guest." });
    expect(asked.body.status).toBe("changes-requested");
    expect((await desk(dj)).submissions[0].feedback).toBe("Name the second guest.");
    expect(await inbox(dj)).toContain('"Episode 1: First Light" needs changes');
  });

  it("6. the DJ revises and resubmits", async () => {
    await call("PATCH", path(), dj, { guests: ["MC Lupita", "Beto"] });
    expect((await call("POST", path("/submit"), dj)).body.status).toBe("pending");
  });

  it("7. the producer approves", async () => {
    expect((await call("POST", path("/review"), dj, { decision: "approve" })).status).toBe(403);
    const done = await call("POST", path("/review"), producer, { decision: "approve" });
    expect(done.body).toMatchObject({ status: "approved", feedback: null, airedAt: null, archiveEpisodeId: null });
  });

  it("8 and 9. a failed transfer is recovered without uploading twice", async () => {
    // Fails after the upload: the station hasn't imported the file yet
    station.failNext = "import";
    let tried = await call("POST", path("/schedule"), producer, {});
    expect(tried.status).toBe(502);
    expect(tried.body.error).toContain("hasn't imported");
    // Fails later still, on the schedule itself
    station.failNext = "schedule";
    tried = await call("POST", path("/schedule"), producer, {});
    expect(tried.status).toBe(502);
    let row = (await desk(producer)).submissions[0];
    expect(row).toMatchObject({ status: "approved", onStation: true, airedAt: null });
    expect(row.transferError).toContain("500");

    const done = await call("POST", path("/schedule"), producer, {});
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: "scheduled", transferError: null, airedAt: null });
    expect(station.uploads).toEqual([expect.stringMatching(new RegExp(`Shows/southside-sundays/submission-${recording.id}\\.wav$`))]);
    expect(station.playlists).toHaveLength(1);
    expect(station.playlists[0]).toMatchObject({ name: `Southside Sundays #${recording.id}`, files: [`Shows/southside-sundays/submission-${recording.id}.wav`] });
    expect(station.playlists[0].schedule_items).toHaveLength(1);
    expect(station.playlists[0].schedule_items[0]).toMatchObject({ loop_once: true });
    expect(station.calls).not.toContain("POST schedule");
  });

  it("10. a passed air time proves nothing; the producer confirms the broadcast", async () => {
    expect((await call("POST", path("/confirm-aired"), producer)).status).toBe(409);
    expect((await call("POST", path("/publish"), producer)).status).toBe(409);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * HOUR + 5 * 60_000);
    // On air by the timetable, still not recorded as aired
    expect((await call("GET", "/api/schedule")).body.map((s: any) => s.status)).toEqual(["live"]);
    vi.setSystemTime(Date.now() + 2 * HOUR);
    expect((await call("GET", "/api/schedule")).body.map((s: any) => s.status)).toEqual(["past"]);
    expect((await desk(producer)).submissions[0]).toMatchObject({ status: "scheduled", airedAt: null });

    const confirmed = await call("POST", path("/confirm-aired"), producer);
    expect(confirmed.body).toMatchObject({ status: "aired", airedConfirmedBy: "pat", archiveEpisodeId: null });
    expect((await desk(producer)).slots[0].status).toBe("completed");
    expect((await call("GET", "/api/episodes")).body).toEqual([]);
  });

  it("11. the producer publishes it to the archive, once", async () => {
    expect((await call("POST", path("/publish"), dj)).status).toBe(403);
    expect((await call("POST", path("/publish"), editor)).status).toBe(403);
    episodeId = (await call("POST", path("/publish"), producer)).body.episodeId;
    expect((await call("POST", path("/publish"), producer)).body.episodeId).toBe(episodeId);
    expect((await call("GET", "/api/episodes")).body).toHaveLength(1);
    const audio = await call("GET", `/api/episodes/${episodeId}/audio`);
    expect(audio.status).toBe(200);
    expect(audio.type).toContain("audio");

    // Taking it down hides the page and the audio; putting it back reuses the same episode
    await call("POST", path("/unpublish"), producer);
    expect((await call("GET", `/api/episodes/${episodeId}`)).status).toBe(404);
    expect((await call("GET", `/api/episodes/${episodeId}/audio`)).status).toBe(404);
    expect((await call("POST", path("/publish"), producer)).body.episodeId).toBe(episodeId);
  });

  it("12. the episode is linked to its programme and contributor", async () => {
    const page = (await call("GET", `/api/episodes/${episodeId}`)).body;
    expect(page).toMatchObject({
      showId: programme.id, hostId: ids.dee, hostName: "DJ Dee", seriesTitle: "Southside Sundays",
      guests: ["MC Lupita", "Beto"], artworkCredit: "Photo: Sam Rivera", audioUrl: `/api/episodes/${episodeId}/audio`,
    });
    expect(JSON.parse(page.tracklist)).toEqual([
      { artist: "Los Vecinos", title: "Primera", timestamp: 0 }, { artist: "Nube", title: "Segunda", timestamp: 250 },
    ]);
    expect(JSON.stringify(page)).not.toContain(process.env.FILES_DIR);
  });

  it("13. an editor attaches that exact episode to an article", async () => {
    let article = (await call("POST", "/api/editorial/projects", editor, { title: "A morning with Dee", type: "essay", content: "<p>Profile.</p>" })).body;
    article = (await call("PATCH", `/api/editorial/projects/${article.id}`, editor, {
      version: article.version, relatedMedia: [{ type: "episode", id: episodeId, title: "Episode 1: First Light" }],
    })).body;
    await call("POST", `/api/editorial/projects/${article.id}/publish`, editor);
    const page = (await call("GET", `/api/editorial/content/${article.id}`)).body;
    expect(page.relatedMedia).toEqual([{ type: "episode", id: episodeId, title: "Episode 1: First Light" }]);
  });

  it("14. a DJ cannot reach another DJ's programme", async () => {
    const theirs = (await call("POST", "/api/studio/programmes", producer, { title: "Night Signals" })).body;
    await call("PUT", `/api/studio/programmes/${theirs.id}/hosts`, producer, { adminIds: [ids.rio] });
    expect((await desk(otherDj)).programmes.map((p: any) => p.title)).toEqual(["Night Signals"]);
    expect((await desk(otherDj)).submissions).toEqual([]);
    for (const [method, url, body] of [
      ["PATCH", path(), { title: "Taken over" }],
      ["GET", path("/audio"), undefined],
      ["POST", path("/audio"), file("x.mp3", Buffer.from("x"), "audio/mpeg")],
      ["POST", path("/submit"), {}],
      ["PATCH", `/api/studio/programmes/${programme.id}`, { description: "Taken over" }],
      ["POST", "/api/studio/submissions", { showId: programme.id, title: "Squatting" }],
    ] as const) {
      expect((await call(method, url, otherDj, body)).status, `${method} ${url}`).toBe(404);
    }
    // A host may describe their own programme but not rename it
    const mine = await call("PATCH", `/api/studio/programmes/${theirs.id}`, otherDj, { description: "Late and low.", title: "Renamed" });
    expect(mine.body).toMatchObject({ title: "Night Signals", description: "Late and low." });
  });

  it("15. a deactivated DJ keeps their credits", async () => {
    vi.useRealTimers();
    expect((await call("PATCH", `/api/staff/${ids.dee}`, owner, { active: false })).status).toBe(200);
    expect((await call("GET", "/api/studio", dj)).status).toBe(401);
    expect((await call("GET", `/api/episodes/${episodeId}`)).body).toMatchObject({ hostName: "DJ Dee", hostId: ids.dee });
    const view = await desk(producer);
    expect(view.programmes.find((p: any) => p.id === programme.id).hosts).toEqual([{ id: ids.dee, name: "DJ Dee", active: false }]);
    expect(view.submissions.find((s: any) => s.id === recording.id).residentName).toBe("DJ Dee");
  });
});

describe("what the journey doesn't cover", () => {
  it("handles a live show: no upload to the station, recording added afterwards", async () => {
    const soon = new Date(Date.now() + HOUR).toISOString();
    const booked = (await call("POST", "/api/studio/slots", producer, { showId: programme.id, startsAt: soon, format: "live" })).body;
    let live = (await call("POST", "/api/studio/submissions", producer, {
      showId: programme.id, slotId: booked.id, title: "Live from the studio", description: "Open decks.", rightsConfirmed: true,
    })).body;
    const at = (suffix: string) => `/api/studio/submissions/${live.id}${suffix}`;
    expect(live.format).toBe("live");
    expect((await call("POST", at("/submit"), producer)).body.status).toBe("pending");
    await call("POST", at("/review"), producer, { decision: "approve" });
    expect((await call("POST", at("/schedule"), producer, {})).status).toBe(409);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * HOUR);
    expect((await call("POST", at("/confirm-aired"), producer)).body.status).toBe("aired");
    expect((await call("POST", at("/publish"), producer)).status).toBe(409); // no recording yet
    await call("POST", at("/audio"), producer, file("live.mp3", syntheticAudio(), "audio/mpeg"));
    expect((await call("POST", at("/publish"), producer)).status).toBe(200);
    vi.useRealTimers();
  });

  it("refuses a second transfer while one is running", async () => {
    let next = (await call("POST", "/api/studio/submissions", producer, {
      showId: programme.id, title: "Double press", description: "x", broadcastDate: new Date().toISOString(), rightsConfirmed: true,
    })).body;
    const at = (suffix: string) => `/api/studio/submissions/${next.id}${suffix}`;
    await call("POST", at("/audio"), producer, file("a.mp3", syntheticAudio(), "audio/mpeg"));
    await call("POST", at("/submit"), producer);
    await call("POST", at("/review"), producer, { decision: "approve" });
    const airDate = new Date(Date.now() + 24 * HOUR).toISOString();
    const before = station.uploads.length;
    const both = await Promise.all([1, 2].map(() => call("POST", at("/schedule"), producer, { airDate })));
    expect(both.map(r => r.status).sort()).toEqual([200, 409]);
    expect(station.uploads).toHaveLength(before + 1);
    expect((await call("POST", at("/did-not-air"), producer)).body.status).toBe("approved");
    await call("POST", at("/schedule"), producer, { airDate });
    expect(station.uploads).toHaveLength(before + 1);
  });

  it("keeps a resident's list to that resident, without private notes", async () => {
    const [a, b] = await h.db.insert(schema.residents).values([
      { username: "res-a", password: "res-a-password", displayName: "Resident A", azuracastUsername: "a", azuracastPassword: "x", mountPoint: "/a" },
      { username: "res-b", password: "res-b-password", displayName: "Resident B", azuracastUsername: "b", azuracastPassword: "x", mountPoint: "/b" },
    ]).returning();
    await h.db.insert(schema.episodeSubmissions).values({
      residentId: b.id, residentName: "Resident B", title: "B's show", genre: "house",
      audioFilePath: "/private/b.mp3", audioFileName: "b.mp3", audioFileSize: 1, adminNotes: "staff only",
    });
    // The old sign-in is retired; these checks cover it for the period it may be reopened
    process.env.RESIDENT_LEGACY_LOGIN = "on";
    const login = await realFetch(base + "/api/resident/login", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "res-a", password: "res-a-password" }),
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    expect((await call("GET", `/api/resident/episodes?residentId=${b.id}`, cookie)).body).toEqual([]);
    const own = await call("GET", `/api/resident/episodes?residentId=${a.id}`, cookie);
    expect(own.status).toBe(200);
    delete process.env.RESIDENT_LEGACY_LOGIN;
  });

  it("lets a producer decide a resident's submission and returns no error afterwards", async () => {
    const [row] = await h.db.select().from(schema.episodeSubmissions).where(eq(schema.episodeSubmissions.title, "B's show"));
    expect((await call("POST", `/api/studio/submissions/${row.id}/review`, producer, { decision: "changes", feedback: "x" })).status).toBe(409);
    const done = await call("PATCH", `/api/admin/episode-submissions/${row.id}`, producer, { status: "approved" });
    expect(done.status).toBe(200);
    expect(done.body.submission).toMatchObject({ status: "approved", reviewedBy: "pat", adminNotes: "staff only" });
  });
});
