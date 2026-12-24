import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, writeFile, readdir } from "fs/promises";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../shared/schema";

// Real SQL against a disposable Postgres kept on disk. A "restart" closes the database and the
// storage object; a "fresh deployment" also starts from an empty working directory.
const h = vi.hoisted(() => ({ db: null as any }));
vi.mock("../server/db", () => ({ get db() { return h.db; } }));

const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");
const originalCwd = process.cwd();
let root = "";
let client: PGlite;
let storage: any;
let residentId = 0;

async function boot(workdir: string) {
  process.chdir(workdir);
  client = new PGlite(path.join(root, "pg"));
  h.db = drizzle(client, { schema });
  vi.resetModules();
  const { DrizzleStorage } = await import("../server/dbStorage");
  storage = new DrizzleStorage();
}

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "persist-"));
  await boot(await mkdtemp(path.join(root, "deploy-a-")));
  const { apply } = await pushSchema(schema, h.db);
  await apply();
  const [r] = await h.db.insert(schema.residents)
    .values({ username: "fixture", password: "not-a-real-password", displayName: "Fixture Resident", azuracastUsername: "fixture", azuracastPassword: "not-a-real-password", mountPoint: "/live/fixture" } as any)
    .returning();
  residentId = r.id;
});

afterAll(async () => {
  process.chdir(originalCwd);
  await client.close();
  await rm(root, { recursive: true, force: true });
});

const episode = () => ({
  residentId, residentName: "Fixture Resident", title: "Fixture episode", genre: "Mixed",
  audioFilePath: "fixtures/a.mp3", audioFileName: "a.mp3", audioFileSize: 10, tags: ["one", "two"],
});

describe("episode submissions", () => {
  it("accepts the ISO date strings the scheduling route sends", async () => {
    const created = await storage.createEpisodeSubmission(episode());
    expect(created.status).toBe("pending");
    const updated = await storage.updateEpisodeSubmission(created.id, {
      status: "scheduled", scheduledAirDate: "2027-01-02T18:00:00.000Z", id: 999,
    } as any);
    expect(updated.id).toBe(created.id);
    expect(updated.scheduledAirDate.toISOString()).toBe("2027-01-02T18:00:00.000Z");
    expect(await storage.getEpisodeSubmissions({ status: "scheduled", residentId })).toHaveLength(1);
  });
});

describe("album recommendations", () => {
  let albumId = 0;
  let pickId = 0;

  it("replaces a voter's earlier vote and totals the rest", async () => {
    albumId = (await storage.createAlbumSuggestion({ artist: "A", title: "T", suggestedBy: "fixture" })).id;
    await storage.voteOnAlbumSuggestion(albumId, "one", 1);
    await storage.voteOnAlbumSuggestion(albumId, "one", -1);
    await storage.voteOnAlbumSuggestion(albumId, "two", 1);
    const [row] = await storage.getAlbumSuggestionsWithVotes();
    expect(row).toMatchObject({ voteCount: 0, approvalCount: 1 });
    expect(row.votes).toHaveLength(2);
  });

  it("publishes a list with its albums, and protects an album that is on it", async () => {
    pickId = (await storage.createAlbumPick({ month: "2027-01", title: "January", createdBy: "fixture", slug: "2027-01" })).id;
    await storage.addAlbumToPickDraft({ pickId, suggestionId: albumId, rank: 1, addedBy: "fixture" });
    expect(await storage.getPublishedAlbumPickWithItems("2027-01")).toBeNull();
    expect(await storage.getDraftAlbumPicks()).toHaveLength(1);
    await storage.publishAlbumPick(pickId);
    const published = await storage.getPublishedAlbumPickWithItems("2027-01");
    expect(published.items[0].album.artist).toBe("A");
    await expect(storage.deleteAlbumSuggestion(albumId)).rejects.toThrow(/on a list/);
  });

  it("ignores fields that are not columns when a route passes the request body through", async () => {
    const [item] = await storage.getAlbumPickItems(pickId);
    const updated = await storage.updateAlbumPickItem(item.id, { blurb: "Note", album: { x: 1 }, createdAt: "junk", id: 500 } as any);
    expect(updated).toMatchObject({ id: item.id, blurb: "Note" });
  });
});

describe("survives hosting changes", () => {
  it("keeps everything after a restart and after a fresh deployment, with nothing written to disk", async () => {
    await storage.updateCurrentPlayback({ title: "First" });
    await storage.updateCurrentPlayback({ title: "Second" });
    const playlist = await storage.createPlaylistSubmission({
      title: "P", curatorName: "fixture", platform: "spotify", playlistUrl: "https://example.com/p",
    } as any);
    await storage.likePlaylistSubmission(playlist.id);
    await storage.likePlaylistSubmission(playlist.id);

    for (const label of ["restart", "fresh deployment"]) {
      await client.close();
      const workdir = await mkdtemp(path.join(root, "deploy-b-"));
      await boot(workdir);
      expect(await storage.getEpisodeSubmissions(), label).toHaveLength(1);
      expect(await storage.getAlbumSuggestions(), label).toHaveLength(1);
      expect((await storage.getPublishedAlbumPicks()).map((p: any) => p.title), label).toEqual(["January"]);
      expect((await storage.getCurrentPlayback()).title, label).toBe("Second");
      expect((await storage.getPlaylistSubmissionById(playlist.id)).likes, label).toBe(2);
      const data = await readdir(path.join(workdir, "data")).catch(() => []);
      expect(data.filter(f => /album|episodeSubmissions|currentPlayback/.test(f)), label).toEqual([]);
    }
  });
});

describe("importing the old local files", () => {
  const legacy = async (files: Record<string, unknown>) => {
    const dir = await mkdtemp(path.join(root, "legacy-"));
    for (const [name, rows] of Object.entries(files)) await writeFile(path.join(dir, `${name}.json`), JSON.stringify(rows));
    return dir;
  };
  const old = { id: 40, artist: "Old", title: "Record", suggestedBy: "fixture", status: "accepted", createdAt: "2026-01-01T00:00:00.000Z" };
  const vote = { id: 41, suggestionId: 40, voterUsername: "one", value: 1, createdAt: "2026-01-02T00:00:00.000Z" };
  const orphan = { ...vote, id: 42, suggestionId: 12345 };
  const count = async () => (await storage.getAlbumSuggestions()).length;

  it("reports a dry run without writing anything", async () => {
    const { importLocalCollections } = await import("../server/importLocalCollections");
    const before = await count();
    const report = await importLocalCollections(await legacy({ albumSuggestions: [old], albumVotes: [vote] }), { dryRun: true });
    expect(report.find(r => r.collection === "albumVotes")?.imported).toEqual([41]);
    expect(await count()).toBe(before);
  });

  it("copies records once, keeps ids, skips orphans and leaves room for new rows", async () => {
    const { importLocalCollections } = await import("../server/importLocalCollections");
    const dir = await legacy({ albumSuggestions: [old], albumVotes: [vote, orphan] });

    const first = await importLocalCollections(dir);
    expect(first.find(r => r.collection === "albumVotes")).toMatchObject({ found: 2, imported: [41], orphaned: [42] });
    await storage.updateAlbumSuggestion(40, { status: "rejected" }); // edited after the import
    const second = await importLocalCollections(dir);
    expect(second.find(r => r.collection === "albumSuggestions")).toMatchObject({ imported: [], alreadyThere: 1 });
    expect((await storage.getAlbumSuggestionById(40)).status).toBe("rejected");
    expect(await storage.getAlbumVotesForSuggestion(40)).toHaveLength(1);

    expect((await storage.getAlbumSuggestionById(40)).createdAt.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    const next = await storage.createAlbumSuggestion({ artist: "New", title: "One", suggestedBy: "fixture" });
    expect(next.id).toBeGreaterThan(40);
  });

  it("writes nothing at all when an id already belongs to a different record", async () => {
    const { importLocalCollections } = await import("../server/importLocalCollections");
    const taken = (await storage.getAlbumSuggestions())[0];
    const before = await count();
    const dir = await legacy({
      albumSuggestions: [{ ...old, id: 900 }, { ...old, id: taken.id, title: "Someone else" }],
      albumVotes: [{ ...vote, id: 901, suggestionId: taken.id }],
    });
    await expect(importLocalCollections(dir)).rejects.toThrow(`albumSuggestions id ${taken.id}`);
    expect(await count()).toBe(before);
    expect(await storage.getAlbumSuggestionById(900)).toBeUndefined();
    expect((await storage.getAlbumVotesForSuggestion(taken.id)).map((v: any) => v.id)).not.toContain(901);
  });
});
